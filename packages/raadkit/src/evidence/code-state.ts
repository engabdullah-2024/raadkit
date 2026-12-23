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
  const git = async (args: string[], env: NodeJS.ProcessEnv = {}) =>
    (
      await run('git', args, {
        cwd: dir,
        env: { ...process.env, ...env },
        timeout: 30_000,
        maxBuffer: 1 << 26,
        windowsHide: true,
      })
    ).stdout.trim();
  const temp = mkdtempSync(join(tmpdir(), 'raadkit-index-'));
  try {
    const top = await git(['rev-parse', '--show-toplevel']);
    const objects = resolve(dir, await git(['rev-parse', '--git-path', 'objects']));
    const index = resolve(dir, await git(['rev-parse', '--git-path', 'index']));
    if (existsSync(index)) copyFileSync(index, join(temp, 'index'));
    mkdirSync(join(temp, 'objects'));
    const env = {
      GIT_INDEX_FILE: join(temp, 'index'),
      GIT_OBJECT_DIRECTORY: join(temp, 'objects'),
      GIT_ALTERNATE_OBJECT_DIRECTORIES: JSON.stringify(objects),
    };
    await git(['-C', top, 'add', '-A', '--', '.', ':(exclude,glob)**/.raadkit/**'], env);
    const tree = await git(['write-tree'], env);
    const commit = await git(['rev-parse', '--verify', '-q', 'HEAD']).catch(() => null);
    return { commit, tree };
  } catch {
    return { commit: null, tree: null };
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
