import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { UPSTREAM_REPOSITORY } from './sync-upstream';

const shaSchema = z.string().regex(/^[a-f0-9]{40}$/);
const releasesSchema = z.array(
  z.array(
    z.object({ tag_name: z.string(), draft: z.boolean(), published_at: z.string().nullable() }),
  ),
);
const comparisonSchema = z
  .array(
    z.object({
      total_commits: z.number().int().nonnegative(),
      commits: z.array(z.object({ sha: shaSchema, commit: z.object({ message: z.string() }) })),
    }),
  )
  .min(1);
const releaseTag = /^chromium99-v\d+\.\d+\.\d+(?:-[\w.-]+)?-build\.\d+\.\d+$/;
const entryLimit = 50;

type Commit = { sha: string; subject: string };
type GithubReader = (endpoint: string) => unknown;

function github(endpoint: string): unknown {
  return JSON.parse(
    execFileSync('gh', ['api', endpoint, '--paginate', '--slurp'], {
      encoding: 'utf8',
      timeout: 120000,
      maxBuffer: 16 * 1024 * 1024,
    }),
  );
}

function plainText(value: string): string {
  return (value.trim().split(/\r?\n/, 1)[0] ?? '')
    .slice(0, 500)
    .replace(/[\\`*_{}[\]<>#|]/g, '\\$&');
}

function commitList(commits: Commit[], repository: string): string[] {
  const lines = commits
    .slice(0, entryLimit)
    .map(
      ({ sha, subject }) =>
        `- ${plainText(subject)}（[${sha.slice(0, 7)}](https://github.com/${repository}/commit/${sha})）`,
    );
  if (commits.length > entryLimit) {
    lines.push(`- 另有 ${commits.length - entryLimit} 条提交，详见下方完整差异。`);
  }
  return lines;
}

/** Compare actual published builds, including prereleases and same-version rebuilds. */
export function generateChangelog(options: {
  root: string;
  repository: string;
  source?: string;
  currentTag?: string;
  readGithub?: GithubReader;
}): string {
  const { root, repository, currentTag = '', source = 'HEAD', readGithub = github } = options;
  assert(/^[\w.-]+\/[\w.-]+$/.test(repository), 'Invalid GitHub repository');
  assert(source === 'HEAD' || /^[a-f0-9]{40}$/.test(source), 'Invalid source commit');
  const git = (...args: string[]) =>
    execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      timeout: 30000,
      maxBuffer: 16 * 1024 * 1024,
    }).trim();
  const sourceSha = shaSchema.parse(git('rev-parse', '--verify', `${source}^{commit}`));
  const releases = releasesSchema
    .parse(readGithub(`repos/${repository}/releases?per_page=100`))
    .flat()
    .filter((release) => !release.draft && releaseTag.test(release.tag_name))
    .map((release) => {
      const published = Date.parse(release.published_at ?? '');
      assert(Number.isFinite(published), 'Missing release publication time');
      return { ...release, published };
    })
    .sort((a, b) => b.published - a.published);
  const cutoff = releases.find((release) => release.tag_name === currentTag)?.published ?? Infinity;
  let previous: { tag: string; sha: string } | undefined;
  for (const release of releases) {
    if (release.published >= cutoff) continue;
    const sha = shaSchema.parse(
      git('rev-parse', '--verify', `refs/tags/${release.tag_name}^{commit}`),
    );
    const ancestor = spawnSync('git', ['merge-base', '--is-ancestor', sha, sourceSha], {
      cwd: root,
    });
    assert(ancestor.status === 0 || ancestor.status === 1, 'Cannot determine release ancestry');
    if (ancestor.status === 0) {
      previous = { tag: release.tag_name, sha };
      break;
    }
  }

  const range = previous ? `${previous.sha}..${sourceSha}` : sourceSha;
  const history = git('log', '--reverse', '--format=%H%x00%s', range);
  const commits = history
    ? history.split('\n').map((line) => {
        const [sha, subject] = line.split('\0');
        assert(subject !== undefined, 'Invalid Git commit record');
        return { sha: shaSchema.parse(sha), subject };
      })
    : [];
  const marker = (revision: string) =>
    shaSchema.parse(git('show', `${revision}:.github/upstream-revision`));
  const upstream = marker(sourceSha);
  const oldUpstream = previous ? marker(previous.sha) : undefined;
  const lines = ['## 更新日志', ''];
  if (previous) {
    lines.push(
      `对比上一已发布构建：[${previous.tag}](https://github.com/${repository}/releases/tag/${previous.tag})。`,
      '',
    );
  } else {
    lines.push('首次发布 Chromium 99 兼容构建，以下列出本仓库提交记录。', '');
  }
  lines.push('### 本仓库更新', '');
  if (commits.length) {
    lines.push(
      `包含 ${commits.length} 条提交；提交标题保留原文，便于对应源码。`,
      '',
      ...commitList(commits, repository),
    );
  } else {
    lines.push('本次为同一源码的重新打包，相比上一已发布构建没有新增代码提交。');
  }
  if (previous) {
    lines.push(
      '',
      `[本仓库完整差异](https://github.com/${repository}/compare/${previous.sha}...${sourceSha})`,
    );
  }
  lines.push('', '### 上游同步', '');
  if (oldUpstream && oldUpstream !== upstream) {
    const endpoint = `repos/${UPSTREAM_REPOSITORY}/compare/${oldUpstream}...${upstream}?per_page=100`;
    const pages = comparisonSchema.parse(readGithub(endpoint));
    const changes = [
      ...new Map(
        pages
          .flatMap((page) => page.commits)
          .map((commit) => [commit.sha, { sha: commit.sha, subject: commit.commit.message }]),
      ).values(),
    ];
    const firstPage = pages[0];
    assert(firstPage, 'Missing upstream comparison');
    assert.equal(changes.length, firstPage.total_commits, 'Incomplete upstream changelog');
    lines.push(
      `上游基准从 \`${oldUpstream.slice(0, 7)}\` 更新至 \`${upstream.slice(0, 7)}\`，新增 ${changes.length} 条上游提交。`,
      '',
    );
    lines.push(...commitList(changes, UPSTREAM_REPOSITORY));
    if (!changes.length) lines.push('上游历史发生回退或改写，请查看完整差异。');
    lines.push(
      '',
      `[上游完整差异](https://github.com/${UPSTREAM_REPOSITORY}/compare/${oldUpstream}...${upstream})`,
    );
  } else if (oldUpstream) {
    lines.push('本次上游同步基准未变化，没有新增上游提交。');
  } else {
    lines.push(
      `初始上游基准：[${upstream.slice(0, 7)}](https://github.com/${UPSTREAM_REPOSITORY}/commit/${upstream})。`,
    );
  }
  return lines.join('\n') + '\n';
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.stdout.write(
    generateChangelog({
      root: process.cwd(),
      repository: process.env.GITHUB_REPOSITORY || '',
      source: process.env.SOURCE_SHA || 'HEAD',
      currentTag: process.env.RELEASE_TAG,
    }),
  );
}
