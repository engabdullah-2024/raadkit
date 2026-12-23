import { execFile } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import type { CodeState } from './types.js';

const run = promisify(execFile);

/**
 * Identifies the code by content, including uncommitted files, so evidence survives a commit
 * but not an edit. Works on a temporary index: the user's repository is not modified.
 */
export async function codeState(dir: string): Promise<CodeState> {
  // Virus scanners and editors can lock files for a moment, mostly on Windows. A single failed
  // command must not make good evidence look stale.
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await readState(dir, await git(dir, ['rev-parse', '--show-toplevel']));
    } catch (error) {
      const { code, stderr } = error as { code?: unknown; stderr?: string };
      if (code === 'ENOENT' || /not a git repository/i.test(stderr ?? '')) break;
      if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 200));
    }
  }
  return { commit: null, tree: null };
}

async function git(cwd: string, args: string[], env: NodeJS.ProcessEnv = {}): Promise<string> {
  const options = {
    cwd,
    env: { ...process.env, LC_ALL: 'C', ...env },
    timeout: 30_000,
    maxBuffer: 1 << 26,
    windowsHide: true,
  };
  return (await run('git', args, options)).stdout.trim();
}

async function readState(dir: string, top: string): Promise<CodeState> {
  const temp = mkdtempSync(join(tmpdir(), 'raadkit-index-'));
  try {
    const objects = resolve(dir, await git(dir, ['rev-parse', '--git-path', 'objects']));
    const index = resolve(dir, await git(dir, ['rev-parse', '--git-path', 'index']));
    if (existsSync(index)) copyFileSync(index, join(temp, 'index'));
    mkdirSync(join(temp, 'objects'));
    const env = {
      GIT_INDEX_FILE: join(temp, 'index'),
      GIT_OBJECT_DIRECTORY: join(temp, 'objects'),
      GIT_ALTERNATE_OBJECT_DIRECTORIES: JSON.stringify(objects),
    };
    await git(top, ['add', '-A', '--', '.', ':(exclude,glob)**/.raadkit/**'], env);
    const tree = await git(top, ['write-tree'], env);
    const commit = await git(dir, ['rev-parse', '--verify', '-q', 'HEAD']).catch(() => null);
    return { commit, tree };
  } finally {
    try {
      rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      // A locked temporary file is not a reason to fail. The system cleans its temp folder.
    }
  }
}
