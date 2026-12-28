// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { prepareUpstreamUpdate } from '@/scripts/sync-upstream';

function scenario(conflict: boolean) {
  const root = mkdtempSync(join(tmpdir(), 'upstream-sync-'));
  const upstream = join(root, 'upstream');
  const local = join(root, 'local');
  mkdirSync(upstream);
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const commit = (cwd: string) => {
    git(cwd, 'add', '-A');
    git(
      cwd,
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.invalid',
      'commit',
      '-qm',
      'fixture',
    );
  };
  git(upstream, 'init', '-b', 'main');
  git(upstream, 'config', 'core.autocrlf', 'false');
  writeFileSync(join(upstream, 'source.txt'), 'original\n');
  mkdirSync(join(upstream, '.github'));
  writeFileSync(join(upstream, '.github/owned.yml'), 'upstream\n');
  commit(upstream);
  const base = git(upstream, 'rev-parse', 'HEAD');
  // Match the derivative's independent initial import, without shared commit ancestry.
  mkdirSync(local);
  git(local, 'init', '-b', 'master');
  git(local, 'config', 'core.autocrlf', 'false');
  mkdirSync(join(local, '.github'));
  writeFileSync(join(local, 'source.txt'), 'original\n');
  writeFileSync(join(local, '.github/upstream-revision'), base + '\n');
  writeFileSync(join(local, '.github/owned.yml'), 'derivative\n');
  writeFileSync(join(local, 'compatibility.txt'), 'chrome99\n');
  if (conflict) writeFileSync(join(local, 'source.txt'), 'local fix\n');
  commit(local);
  return { root, upstream, local, git, commit };
}

describe('upstream three-way synchronization', () => {
  it('applies clean upstream changes while preserving compatibility and owned workflows', () => {
    const s = scenario(false);
    try {
      expect(prepareUpstreamUpdate(s.local, s.upstream)).toBe(false);
      writeFileSync(join(s.upstream, 'source.txt'), 'upstream update\n');
      writeFileSync(join(s.upstream, '.github/owned.yml'), 'changed upstream workflow\n');
      s.commit(s.upstream);
      const before = s.git(s.local, 'rev-parse', 'HEAD');
      expect(prepareUpstreamUpdate(s.local, s.upstream)).toBe(true);
      expect(readFileSync(join(s.local, 'source.txt'), 'utf8')).toBe('upstream update\n');
      expect(readFileSync(join(s.local, 'compatibility.txt'), 'utf8')).toBe('chrome99\n');
      expect(readFileSync(join(s.local, '.github/owned.yml'), 'utf8')).toBe('derivative\n');
      expect(s.git(s.local, 'rev-parse', 'HEAD')).toBe(before);
      expect(readFileSync(join(s.local, '.github/upstream-revision'), 'utf8').trim()).toBe(
        s.git(s.upstream, 'rev-parse', 'HEAD'),
      );
    } finally {
      rmSync(s.root, { recursive: true, force: true });
    }
  });
  it('stops on conflicts without committing or advancing the upstream checkpoint', () => {
    const s = scenario(true);
    try {
      const base = readFileSync(join(s.local, '.github/upstream-revision'), 'utf8');
      const before = s.git(s.local, 'rev-parse', 'HEAD');
      writeFileSync(join(s.upstream, 'source.txt'), 'conflicting upstream fix\n');
      s.commit(s.upstream);
      expect(() => prepareUpstreamUpdate(s.local, s.upstream)).toThrow();
      expect(s.git(s.local, 'rev-parse', 'HEAD')).toBe(before);
      expect(readFileSync(join(s.local, '.github/upstream-revision'), 'utf8')).toBe(base);
      expect(s.git(s.local, 'diff', '--name-only', '--diff-filter=U')).toBe('source.txt');
    } finally {
      rmSync(s.root, { recursive: true, force: true });
    }
  });
});
