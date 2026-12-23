import { spawn, type SpawnOptionsWithStdioTuple } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { RaadError } from '../errors.js';
import { VERSION } from '../version.js';
import { codeState } from './code-state.js';
import { redact } from './redact.js';
import { commandReport } from './report.js';
import { newId, Store } from './store.js';
import type { CommandCategory, CommandEvidence } from './types.js';

const LIMIT_MS = 10 * 60_000;
const ANSI = new RegExp(String.raw`\u001b\[[0-9;?]*[A-Za-z]`, 'g');

function packageManager(dir: string): string {
  const found = (
    [
      ['pnpm-lock.yaml', 'pnpm'],
      ['yarn.lock', 'yarn'],
      ['bun.lock', 'bun'],
      ['bun.lockb', 'bun'],
    ] as const
  ).find(([f]) => existsSync(join(dir, f)));
  return found?.[1] ?? 'npm';
}

/** Runs one script that the project already defines. It never accepts a free-form command. */
export async function runScript(
  projectDir: string,
  script: string,
  category: CommandCategory,
): Promise<{ record: CommandEvidence; folder: string }> {
  let scripts: Record<string, unknown>;
  try {
    scripts =
      (
        JSON.parse(readFileSync(join(projectDir, 'package.json'), 'utf8')) as {
          scripts?: Record<string, unknown>;
        }
      ).scripts ?? {};
  } catch {
    throw new RaadError(
      'INVALID_INPUT',
      'No readable package.json in this project.',
      'Open Claude Code in the folder that contains package.json.',
    );
  }
  if (!/^[\w:.-]+$/.test(script) || !Object.hasOwn(scripts, script))
    throw new RaadError(
      'INVALID_INPUT',
      `package.json has no script named "${script}".`,
      `Choose one of: ${Object.keys(scripts).join(', ') || 'none defined'}.`,
    );

  const manager = packageManager(projectDir);
  const command = `${manager} run ${script}`;
  const code = await codeState(projectDir);
  const start = Date.now();
  let output = '';
  const exitCode = await new Promise<number | null>((done, fail) => {
    // Windows package managers are .cmd files, which need a shell. The script name is checked above.
    const options: SpawnOptionsWithStdioTuple<'ignore', 'pipe', 'pipe'> = {
      cwd: projectDir,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: LIMIT_MS,
    };
    const child =
      process.platform === 'win32'
        ? spawn(command, { ...options, shell: true })
        : spawn(manager, ['run', script], options);
    const add = (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-20_000);
    };
    child.stdout.on('data', add);
    child.stderr.on('data', add);
    child.on('error', () =>
      fail(
        new RaadError(
          'COMMAND_FAILED',
          `Could not start ${manager}.`,
          `Install ${manager} or check your PATH.`,
        ),
      ),
    );
    child.on('close', done);
  });
  const status = exitCode === 0 ? 'PASS' : exitCode === null ? 'BLOCKED' : 'FAIL';
  const record: CommandEvidence = {
    id: newId('cmd'),
    origin: 'tool',
    kind: 'command',
    category,
    command,
    exitCode,
    status,
    code,
    confidence: 'high',
    basis: exitCode === null ? 'Stopped before it finished.' : `Exit code ${exitCode}.`,
    createdAt: new Date().toISOString(),
    toolVersion: VERSION,
    project: basename(resolve(projectDir)),
    durationMs: Date.now() - start,
    outputTail: redact(output.replace(ANSI, '').trimEnd().split('\n').slice(-40).join('\n')),
    limitations: [
      `The label "${category}" was chosen by the agent. The script itself decides what is really checked.`,
    ],
  };
  return { record, folder: new Store(projectDir).save(record, { 'report.md': commandReport(record) }) };
}
