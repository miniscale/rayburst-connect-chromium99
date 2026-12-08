import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const UPSTREAM_REPOSITORY = 'AnInsomniacy/rayburst-connect';

/** Apply the upstream delta with Git's three-way conflict detection; never commit or push. */
export function prepareUpstreamUpdate(
  root: string,
  remote = `https://github.com/${UPSTREAM_REPOSITORY}.git`,
): boolean {
  const git = (...args: string[]) =>
    execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      timeout: 120000,
      maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    });
  assert.equal(git('diff', '--name-only'), '', 'Working tree must be clean');
  assert.equal(git('diff', '--cached', '--name-only'), '', 'Index must be clean');
  const marker = join(root, '.github/upstream-revision');
  const previous = readFileSync(marker, 'utf8').trim();
  assert(/^[a-f0-9]{40}$/.test(previous), 'Invalid upstream revision');
  git('fetch', '--no-tags', '--depth=1', remote, previous);
  git('fetch', '--no-tags', '--depth=1', remote, 'main');
  const next = git('rev-parse', 'FETCH_HEAD').trim();
  if (next === previous) return false;
  // The derivative owns its automation. Upstream workflows must not replace it.
  const patch = execFileSync(
    'git',
    ['diff', '--binary', '--full-index', previous, next, '--', '.', ':(exclude).github'],
    { cwd: root, maxBuffer: 64 * 1024 * 1024 },
  );
  if (patch.length)
    execFileSync('git', ['apply', '--3way', '--index'], {
      cwd: root,
      input: patch,
      timeout: 120000,
    });
  writeFileSync(marker, next + '\n');
  git('add', '.github/upstream-revision');
  return true;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const changed = prepareUpstreamUpdate(process.cwd());
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed}\n`);
  console.log(changed ? 'Upstream delta staged for verification.' : 'Upstream is unchanged.');
}
