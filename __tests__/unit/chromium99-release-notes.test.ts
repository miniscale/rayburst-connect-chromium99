// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateChangelog } from '@/scripts/chromium99-release-notes';

const repository = 'example/chromium99';
const baseTag = 'chromium99-v2.2.3-build.4.1';
const currentTag = 'chromium99-v2.2.4-build.7.1';
const oldUpstream = 'a'.repeat(40);
const nextUpstream = 'b'.repeat(40);
const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'release-notes-'));
  roots.push(root);
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  git('init', '-b', 'master');
  mkdirSync(join(root, '.github'));
  writeFileSync(join(root, '.github/upstream-revision'), oldUpstream + '\n');
  const commit = (subject: string) => {
    git('add', '-A');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', subject);
    return git('rev-parse', 'HEAD');
  };
  const initial = commit('Initial compatibility import');
  git('tag', baseTag);
  return { root, git, commit, initial };
}

function releases(...tags: string[]) {
  return [
    tags.map((tag_name) => ({ tag_name, draft: false, published_at: '2026-12-01T00:00:00Z' })),
  ];
}

function comparison(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    sha: (i + 1).toString(16).padStart(40, '0'),
    commit: { message: `Upstream change ${i + 1}\n\nDetails not used as a subject` },
  }));
}

describe('Chromium 99 release changelog', () => {
  it('uses published prereleases and skips drafts, other tracks and future commits', () => {
    const s = fixture();
    writeFileSync(join(s.root, 'fix.txt'), 'fix');
    const source = s.commit('Fix [download](https://example.invalid) #121');
    s.git('tag', currentTag);
    writeFileSync(join(s.root, 'future.txt'), 'future');
    s.commit('Future change');
    const futureTag = 'chromium99-v2.2.4-build.9.1';
    s.git('tag', futureTag);
    const notes = generateChangelog({
      root: s.root,
      repository,
      source,
      currentTag,
      readGithub: () => [
        [
          { tag_name: currentTag, draft: false, published_at: '2026-12-02T00:00:00Z' },
          { tag_name: 'chromium99-v2.2.4-build.8.1', draft: true, published_at: null },
        ],
        ...releases('v2.2.4', futureTag, baseTag),
      ],
    });
    expect(notes).toContain(`对比上一已发布构建：[${baseTag}]`);
    expect(notes).toContain('包含 1 条提交');
    expect(notes).toContain('Fix \\[download\\](https://example.invalid) \\#121');
    expect(notes).not.toContain('Future change');
    expect(notes).not.toContain('Initial compatibility import');
    expect(notes).toContain(`${s.initial}...${source}`);
    expect(notes).toContain('没有新增上游提交');
  });

  it('expands an upstream checkpoint change across all API pages, using committed markers', () => {
    const s = fixture();
    writeFileSync(join(s.root, '.github/upstream-revision'), nextUpstream + '\n');
    const source = s.commit('Merge upstream main after Chromium 99 verification');
    writeFileSync(join(s.root, '.github/upstream-revision'), 'c'.repeat(40) + '\n');
    const changes = comparison(3);
    const readGithub = vi.fn((endpoint: string) =>
      endpoint.includes('/compare/')
        ? [
            { total_commits: 3, commits: changes.slice(0, 2) },
            { total_commits: 3, commits: changes.slice(2) },
          ]
        : releases(baseTag),
    );
    const notes = generateChangelog({ root: s.root, repository, source, readGithub });
    expect(readGithub).toHaveBeenCalledWith(
      `repos/AnInsomniacy/rayburst-connect/compare/${oldUpstream}...${nextUpstream}?per_page=100`,
    );
    expect(notes).toContain('新增 3 条上游提交');
    for (let i = 1; i <= 3; i++) expect(notes).toContain(`Upstream change ${i}`);
    expect(notes).toContain('上游完整差异');
    expect(notes).not.toContain('Details not used');
  });

  it('identifies a same-source rebuild without inventing local or upstream updates', () => {
    const s = fixture();
    const readGithub = vi.fn(() => releases(baseTag));
    const notes = generateChangelog({ root: s.root, repository, readGithub });
    expect(notes).toContain('同一源码的重新打包');
    expect(notes).toContain('没有新增代码提交');
    expect(notes).toContain('没有新增上游提交');
    expect(notes).not.toContain('Initial compatibility import');
    expect(readGithub).toHaveBeenCalledTimes(1);
  });

  it('backfills an older rebuild without using a later release at the same commit', () => {
    const s = fixture();
    const newerTag = 'chromium99-v2.2.4-build.8.1';
    s.git('tag', currentTag);
    s.git('tag', newerTag);
    const notes = generateChangelog({
      root: s.root,
      repository,
      currentTag,
      readGithub: () => [
        [
          { tag_name: newerTag, draft: false, published_at: '2026-12-03T00:00:00Z' },
          { tag_name: baseTag, draft: false, published_at: '2026-12-01T00:00:00Z' },
          { tag_name: currentTag, draft: false, published_at: '2026-12-02T00:00:00Z' },
        ],
      ],
    });
    expect(notes).toContain(`对比上一已发布构建：[${baseTag}]`);
    expect(notes).not.toContain(newerTag);
    expect(notes).toContain('同一源码的重新打包');
  });

  it('renders the first release with an explicit initial upstream baseline', () => {
    const s = fixture();
    const notes = generateChangelog({ root: s.root, repository, readGithub: () => [] });
    expect(notes).toContain('首次发布 Chromium 99 兼容构建');
    expect(notes).toContain('Initial compatibility import');
    expect(notes).toContain(`/commit/${oldUpstream}`);
    expect(notes).not.toContain('对比上一已发布构建');
  });

  it('fails on unavailable release history rather than publishing an empty changelog', () => {
    const s = fixture();
    expect(() =>
      generateChangelog({
        root: s.root,
        repository,
        readGithub: () => {
          throw new Error('GitHub unavailable');
        },
      }),
    ).toThrow('GitHub unavailable');
    expect(() => generateChangelog({ root: s.root, repository, readGithub: () => ({}) })).toThrow();
  });

  it('rejects incomplete upstream history and links omitted entries for a large update', () => {
    const s = fixture();
    writeFileSync(join(s.root, '.github/upstream-revision'), nextUpstream + '\n');
    s.commit('Merge upstream');
    const changes = comparison(51);
    const options = { root: s.root, repository };
    expect(() =>
      generateChangelog({
        ...options,
        readGithub: (endpoint) =>
          endpoint.includes('/compare/')
            ? [{ total_commits: 51, commits: changes.slice(0, 1) }]
            : releases(baseTag),
      }),
    ).toThrow('Incomplete upstream changelog');
    const notes = generateChangelog({
      ...options,
      readGithub: (endpoint) =>
        endpoint.includes('/compare/')
          ? [{ total_commits: 51, commits: changes }]
          : releases(baseTag),
    });
    expect(notes).toContain('新增 51 条上游提交');
    expect(notes).toContain('Upstream change 50');
    expect(notes).not.toContain('Upstream change 51');
    expect(notes).toContain('另有 1 条提交');
    expect(notes).toContain(`${oldUpstream}...${nextUpstream}`);
  });
});
