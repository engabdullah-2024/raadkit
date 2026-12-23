import { execFile, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { startOrderApp } from '../../../../fixtures/order-app/server.mjs';
import { orderScenario, tempDir, tempRepo } from '../helpers.js';

const root = resolve(import.meta.dirname, '../../../..');
const CLI = join(root, 'packages/raadkit/dist/cli.mjs');
beforeAll(() => void spawnSync(process.execPath, [join(root, 'scripts/build.mjs')], { cwd: root }));
const cli = (args: string[], cwd = tempRepo(), env = {}) =>
  new Promise<{ code: number; out: string }>((done) =>
    execFile(
      process.execPath,
      [CLI, ...args],
      { cwd, env: { ...process.env, ...env } },
      (e, stdout, stderr) => done({ code: e ? Number(e.code) : 0, out: stdout + stderr }),
    ),
  );

/** A stand-in for the claude command that records how it was called. */
function fakeClaude(installed: boolean) {
  const dir = tempDir();
  const log = join(dir, 'calls.log');
  const js = join(dir, 'fake.mjs');
  writeFileSync(
    js,
    `import{appendFileSync}from'node:fs';const a=process.argv.slice(2);appendFileSync(${JSON.stringify(log)},a.join(' ')+'\\n');
if(a[0]==='--version')console.log('2.1.357 (Claude Code)');if(a.join(' ')==='plugin list --json')console.log(JSON.stringify(${installed}?[{id:'raadkit@raadkit-marketplace',version:'0.1.0',enabled:true}]:[]));`,
  );
  // cmd.exe reads batch files in an old code page, so the path must not be written into the file.
  if (process.platform === 'win32')
    writeFileSync(join(dir, 'claude.cmd'), `@"${process.execPath}" "%~dp0fake.mjs" %*\r\n`);
  else {
    writeFileSync(join(dir, 'claude'), `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`);
    chmodSync(join(dir, 'claude'), 0o755);
  }
  const config = join(dir, 'config');
  mkdirSync(config);
  writeFileSync(join(config, 'settings.json'), '{"theme":"dark"}');
  return {
    config,
    env: { PATH: `${dir}${delimiter}${process.env['PATH']}`, CLAUDE_CONFIG_DIR: config },
    calls: () => (existsSync(log) ? readFileSync(log, 'utf8') : ''),
  };
}

describe('cli', () => {
  it('prints version and help', async () => {
    expect((await cli(['--version'])).out.trim()).toBe('0.1.0');
    expect((await cli(['--help'])).out).toMatch(/setup[\s\S]*uninstall[\s\S]*doctor[\s\S]*run[\s\S]*demo/);
  });
  it('uses exit codes 0, 1 and 2', async () => {
    const dir = tempRepo();
    const bad = await startOrderApp({ variant: 'unprotected' });
    const file = join(dir, 's.json');
    writeFileSync(file, JSON.stringify(orderScenario(bad.url, { repeat: 1 })));
    expect((await cli(['run', file], dir)).code).toBe(2); // not confirmed
    expect((await cli(['run', file, '--confirm-test-data'], dir)).code).toBe(1);
    expect((await cli(['run', file, '--confirm-test-data', '--scenario', 'lost-request'], dir)).code).toBe(0);
    expect((await cli(['run', join(dir, 'none.json'), '--confirm-test-data'], dir)).code).toBe(2);
    await bad.close();
  });
  it('dry run changes nothing', async () => {
    const c = fakeClaude(false);
    const r = await cli(['setup', '--dry-run'], undefined, c.env);
    expect(r.code).toBe(0);
    expect(r.out).toContain('claude plugin install raadkit@raadkit-marketplace');
    expect(c.calls()).not.toMatch(/install|marketplace/);
    expect(readdirSync(c.config)).toEqual(['settings.json']);
  });
  it('setup backs up settings, then uses the official commands', async () => {
    const c = fakeClaude(false);
    expect((await cli(['setup', '--yes'], undefined, c.env)).code).toBe(0);
    expect(c.calls()).toMatch(
      /plugin marketplace add engabdullah-2024\/raadkit\nplugin install raadkit@raadkit-marketplace/,
    );
    const backup = readdirSync(c.config).find((f) => f.includes('raadkit-backup'))!;
    expect(readFileSync(join(c.config, backup), 'utf8')).toBe('{"theme":"dark"}');
  });
  it('does not install twice', async () => {
    const c = fakeClaude(true);
    expect((await cli(['setup', '--yes'], undefined, c.env)).out).toMatch(/already installed/i);
    expect(c.calls()).not.toMatch(/plugin install/);
  });
  it('uninstall leaves project evidence alone', async () => {
    const c = fakeClaude(true);
    const dir = tempRepo();
    mkdirSync(join(dir, '.raadkit'));
    expect((await cli(['uninstall', '--yes'], dir, c.env)).code).toBe(0);
    expect(c.calls()).toMatch(/plugin uninstall raadkit@raadkit-marketplace/);
    expect(existsSync(join(dir, '.raadkit'))).toBe(true);
  });
  it('explains a missing Claude Code', async () => {
    const r = await cli(['setup', '--yes'], undefined, {
      PATH: dirname(process.execPath) === '/usr/bin' ? '/nonexistent' : dirname(process.execPath),
      CLAUDE_CONFIG_DIR: tempDir(),
      RAADKIT_CLAUDE: 'no-such-claude',
    });
    expect(r.code).toBe(2);
    expect(r.out).toMatch(/CLAUDE_NOT_FOUND[\s\S]*Fix:/);
  });
});
