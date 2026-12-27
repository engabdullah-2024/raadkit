import { execFileSync } from 'node:child_process';
import { symlinkSync, writeFileSync } from 'node:fs';
import { cp } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startOrderApp } from '../../../../fixtures/order-app/server.mjs';
import { orderScenario, tempDir, tempRepo } from '../helpers.js';

const root = resolve(import.meta.dirname, '../../../..');
/** A copy outside the repository, as in Claude Code's cache, with or without its installed dependency. */
async function pluginCopy(withDependency: boolean): Promise<string> {
  const dir = join(tempDir(), 'raadkit');
  // Not cpSync: on Windows with Node 22 it fails when the path has non-ASCII letters.
  await cp(join(root, 'plugins/raadkit'), dir, { recursive: true });
  if (withDependency)
    symlinkSync(join(root, 'packages/raadkit/node_modules'), join(dir, 'node_modules'), 'junction');
  return join(dir, 'dist/server.mjs');
}
let SERVER = '';
beforeAll(async () => {
  execFileSync(process.execPath, [join(root, 'scripts/build.mjs')], { cwd: root });
  SERVER = await pluginCopy(true);
});

type Answer = { action: 'accept' | 'decline' | 'cancel'; content?: Record<string, boolean> };
async function connect(
  mode: 'legacy' | { pin: string },
  cwd = tempRepo(),
  server = SERVER,
  person?: () => Answer,
) {
  const client = new Client(
    { name: 'test', version: '1' },
    { versionNegotiation: { mode }, capabilities: person ? { elicitation: {} } : {} },
  );
  if (person) client.setRequestHandler('elicitation/create', person);
  const env = { ...(process.env as Record<string, string>), CLAUDE_PROJECT_DIR: cwd };
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [server], cwd, env }));
  const call = async (name: string, args: Record<string, unknown>) => {
    const r = await client.callTool({ name, arguments: args });
    return { error: r.isError === true, text: (r.content as { text: string }[])[0]!.text };
  };
  return { client, call, cwd };
}

describe.each([
  ['2025-11-25', 'legacy' as const],
  ['2026-07-28', { pin: '2026-07-28' }],
])('protocol %s', (version, mode) => {
  it('connects and lists all tools', async () => {
    const { client } = await connect(mode);
    expect(client.getNegotiatedProtocolVersion()).toBe(version);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      'raadkit_check',
      'raadkit_record',
      'raadkit_report',
      'raadkit_run',
      'raadkit_script',
    ]);
    expect(tools.find((t) => t.name === 'raadkit_run')!.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
    });
    await client.close();
  });
});

describe.each([
  ['2025-11-25', 'legacy' as const],
  ['2026-07-28', { pin: '2026-07-28' }],
])('who confirms test data, protocol %s', (_version, mode) => {
  const attempt = async (answer: Answer, times = 1) => {
    const app = await startOrderApp({ variant: 'persisted-key' });
    let asked = 0;
    const s = await connect(mode, undefined, SERVER, () => (asked++, answer));
    let last = { error: true, text: '' };
    for (let i = 0; i < times; i++)
      last = await s.call('raadkit_run', {
        scenario: orderScenario(app.url, { scenario: 'happy-path', repeat: 1 }),
        testDataConfirmed: true, // The AI says yes, which must not be enough here.
      });
    await s.client.close();
    await app.close();
    return { ...last, asked, orders: app.orders().length };
  };
  it('runs after the person ticks the box, and asks once per app', async () => {
    const r = await attempt({ action: 'accept', content: { testDataOnly: true } }, 2);
    expect(r.error, r.text).toBe(false);
    expect(r).toMatchObject({ asked: 1, orders: 4 });
  });
  it.each<Answer>([
    { action: 'decline' },
    { action: 'cancel' },
    { action: 'accept', content: { testDataOnly: false } },
  ])('stores nothing after %o', async (answer) => {
    expect(await attempt(answer)).toMatchObject({
      error: true,
      orders: 0,
      text: expect.stringContaining('NOT_CONFIRMED'),
    });
  });
});

it('still starts, and explains the fix, when the dependency install failed', async () => {
  const { client, call } = await connect('legacy', undefined, await pluginCopy(false));
  expect((await call('raadkit_check', {})).text).toMatch(/DEPENDENCY_MISSING[\s\S]*Fix:/);
  await client.close();
});

describe('investigation through MCP', () => {
  let bad: Awaited<ReturnType<typeof startOrderApp>>;
  let good: typeof bad;
  let s: Awaited<ReturnType<typeof connect>>;
  const id = (text: string) => /\b(?:run|cmd|rec|rep)_\d{8}T\d{6}_\w{6}\b/.exec(text)![0];
  beforeAll(async () => {
    bad = await startOrderApp({ variant: 'unprotected' });
    good = await startOrderApp({ variant: 'persisted-key' });
    s = await connect({ pin: '2026-07-28' });
  });
  afterAll(async () => {
    await s.client.close();
    await bad.close();
    await good.close();
  });

  it('needs confirmation of test data', async () => {
    const r = await s.call('raadkit_run', { scenario: orderScenario(bad.url), testDataConfirmed: false });
    expect(r.error).toBe(true);
    expect(bad.orders()).toHaveLength(0);
  });
  it('refuses unsafe targets with a fix', async () => {
    const r = await s.call('raadkit_run', {
      scenario: orderScenario('http://example.com'),
      testDataConfirmed: true,
    });
    expect(r).toMatchObject({ error: true, text: expect.stringMatching(/TARGET_NOT_LOOPBACK[\s\S]*Fix:/) });
  });
  it('goes from failure to cause to report, and rejects unearned claims', async () => {
    const out = await s.call('raadkit_run', {
      scenario: orderScenario(bad.url, { repeat: 1 }),
      scenarios: ['lost-response', 'lost-request'],
      testDataConfirmed: true,
    });
    expect(out.error, out.text).toBe(false);
    expect(out.text.length).toBeLessThan(4000);
    const [fail, pass] = [...out.text.matchAll(/run_\w+?_\w{6}/g)]
      .map((m) => m[0])
      .filter((v, i, a) => a.indexOf(v) === i);
    // Anchored, because error codes such as STEP_FAILED also contain FAIL.
    expect(out.text).toMatch(/^FAIL lost-response[\s\S]*^PASS lost-request/m);

    const claim = 'One order per checkout';
    expect(await s.call('raadkit_record', { type: 'requirement', claim, status: 'PASS' })).toMatchObject({
      error: true,
      text: expect.stringContaining('EVIDENCE_REQUIRED'),
    });
    expect(
      (await s.call('raadkit_record', { type: 'requirement', claim, status: 'PASS', evidence: [fail] }))
        .error,
    ).toBe(true);
    const failed = await s.call('raadkit_record', {
      type: 'requirement',
      claim,
      status: 'FAIL',
      evidence: [fail],
    });
    expect(failed.error, failed.text).toBe(false);
    const cause = await s.call('raadkit_record', {
      type: 'hypothesis',
      claim: 'Retry has no idempotency key',
      status: 'supported',
      evidence: [fail, pass],
    });
    expect(cause.error, cause.text).toBe(false);
    const report = await s.call('raadkit_report', {});
    expect(report.text).toMatch(/1 FAIL/);
    expect(id(report.text)).toMatch(/^rep_/);
  });
  it('makes evidence stale when the code changes', async () => {
    const r = await s.call('raadkit_run', {
      scenario: orderScenario(good.url, { repeat: 1 }),
      testDataConfirmed: true,
    });
    writeFileSync(join(s.cwd, 'changed.js'), '1');
    expect(
      (
        await s.call('raadkit_record', {
          type: 'requirement',
          claim: 'One order',
          status: 'PASS',
          evidence: [id(r.text)],
        })
      ).text,
    ).toContain('different version');
  });
  it('runs only scripts that exist in package.json', async () => {
    writeFileSync(
      join(s.cwd, 'package.json'),
      JSON.stringify({
        name: 'x',
        scripts: { build: 'node -e "console.log(1)"', bad: 'node -e "process.exit(3)"' },
      }),
    );
    expect((await s.call('raadkit_script', { script: 'build', category: 'build' })).text).toMatch(/PASS/);
    expect((await s.call('raadkit_script', { script: 'bad', category: 'test' })).text).toMatch(
      /FAIL[\s\S]*3/,
    );
    for (const script of ['missing', 'build && echo hi', 'toString'])
      expect((await s.call('raadkit_script', { script, category: 'build' })).error).toBe(true);
    const cmd = id((await s.call('raadkit_script', { script: 'build', category: 'build' })).text);
    expect(
      (
        await s.call('raadkit_record', {
          type: 'requirement',
          claim: 'One order',
          status: 'PASS',
          evidence: [cmd],
        })
      ).text,
    ).toContain('cannot support');
  });
});
