import { mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

export const tempDir = () => mkdtempSync(join(tmpdir(), 'raadkit test é-')); // space and accent on purpose

export function tempRepo(): string {
  const dir = tempDir();
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], {
      cwd: dir,
      stdio: 'pipe',
    });
  git('init', '-q');
  git('commit', '-q', '--allow-empty', '-m', 'init');
  return dir;
}

export function readAll(dir: string): string {
  return readdirSync(dir)
    .map((name) => join(dir, name))
    .map((p) => (statSync(p).isDirectory() ? readAll(p) : readFileSync(p, 'latin1')))
    .join('\n');
}

export const orderScenario = (url: string, extra: Record<string, unknown> = {}) => ({
  scenario: 'lost-response',
  target: `${url}/`,
  prepare: [{ fill: '#email', value: 'raad-{{run}}@example.test' }],
  submit: '#submit',
  request: { method: 'POST', path: '/api/orders' },
  settled: { success: '#done', error: '#error', quietMs: 300 },
  probe: { get: '/api/orders?email=raad-{{run}}@example.test', count: '$.orders' },
  expect: { delta: 1 },
  ...extra,
});
