import { expect, describe, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runScenario, runScenarios } from '../../src/engine/run.js';
import { tempRepo } from '../helpers.js';
import { runShop, shop, shopScenario } from './fault-shop.js';

// Every scenario has a broken app, a protected app, and apps that could mislead RaadKit.
// The expected results were written before the engine.
const NO_KEY = `$('go').onclick=()=>say(post())`;
const KEY = `let key=crypto.randomUUID();$('go').onclick=()=>say(post({key}).then(()=>{key=crypto.randomUUID()}))`;
/** Gives up after 700 ms. */
const timeout = (body: string) =>
  `let key=crypto.randomUUID();$('go').onclick=()=>say(post(${body},{signal:AbortSignal.timeout(700)}).then(()=>{key=crypto.randomUUID()}))`;

describe('slow-response', () => {
  it('FAIL: a second click while the first is still waiting stores two', async () => {
    const r = await runShop('slow-response', NO_KEY);
    expect(r.status, r.reason).toBe('FAIL');
    expect(r.trials[0]).toMatchObject({ delta: 2, retried: true });
    expect(r.trials[0]!.writes[0]).toMatchObject({ outcome: 'response-held', serverStatus: 200 });
  });
  it('PASS: the same key is sent again', async () => {
    const r = await runShop('slow-response', KEY);
    expect(r.status, r.reason).toBe('PASS');
    expect(r.trials[0]!.writes).toHaveLength(2);
  });
  it('PASS: the button is disabled while waiting', async () => {
    const r = await runShop(
      'slow-response',
      `$('go').onclick=()=>{$('go').disabled=true;say(post().finally(()=>{$('go').disabled=false}))}`,
    );
    expect(r.status, r.reason).toBe('PASS');
    expect(r.trials[0]).toMatchObject({ retried: false, delta: 1 });
    expect(r.trials[0]!.notes.join()).toContain('could not click');
  });
  it('PASS: the server refuses the copy, and the first answer still arrives last', async () => {
    const r = await runShop('slow-response', NO_KEY, {}, { onePerPerson: true });
    expect(r.status, r.reason).toBe('PASS');
    expect(r.trials[0]!.screens.at(-1)).toBe('success');
  });
});

describe('client-timeout', () => {
  it('FAIL: the app gives up, the server had saved, and the retry stores a copy', async () => {
    const r = await runShop('client-timeout', timeout('{}'));
    expect(r.status, r.reason).toBe('FAIL');
    expect(r.trials[0]).toMatchObject({ delta: 2, retried: true });
    expect(r.trials[0]!.writes[0]!.outcome).toBe('timed-out');
  });
  it('PASS: the retry carries the same key', async () => {
    const r = await runShop('client-timeout', timeout('{key}'));
    expect(r.status, r.reason).toBe('PASS');
  });
  it('FAIL: an app that shows an error without cancelling the request', async () => {
    const r = await runShop(
      'client-timeout',
      `$('go').onclick=()=>say(Promise.race([post(),new Promise((_,no)=>setTimeout(no,700))]))`,
    );
    expect(r.status, r.reason).toBe('FAIL');
  });
  it('UNVERIFIED: the app never gives up', async () => {
    const r = await runShop('client-timeout', NO_KEY, {
      settled: { success: '#ok', error: '#err', timeoutMs: 5000, quietMs: 300, giveUpMs: 1500 },
    });
    expect(r.status).toBe('UNVERIFIED');
    expect(r.reason).toContain('NO_TIMEOUT');
  });
});

describe('server-error', () => {
  it('PASS: nothing was saved, and the customer can try again', async () => {
    const r = await runShop('server-error', NO_KEY);
    expect(r.status, r.reason).toBe('PASS');
    expect(r.trials[0]!.writes[0]).toMatchObject({ outcome: 'error-before-save', serverStatus: null });
  });
  it('FAIL: the app ignores the error and shows success', async () => {
    const r = await runShop(
      'server-error',
      `$('go').onclick=()=>fetch('/orders',{method:'POST',body:JSON.stringify({e:$('e').value})}).then(()=>show('ok'))`,
    );
    expect(r.status, r.reason).toBe('FAIL');
    expect(r.trials[0]!.delta).toBe(0);
    expect(r.observed).toContain('told it worked');
  });
});

describe('error-after-save', () => {
  it('FAIL: the server saved, then answered 500, and the retry stores a copy', async () => {
    const r = await runShop('error-after-save', NO_KEY);
    expect(r.status, r.reason).toBe('FAIL');
    expect(r.trials[0]).toMatchObject({ delta: 2 });
    expect(r.trials[0]!.writes[0]).toMatchObject({ outcome: 'error-after-save', serverStatus: 200 });
    expect(r.limitations.join()).toContain('simulated');
  });
  it('PASS: the retry carries the same key', async () => {
    const r = await runShop('error-after-save', KEY);
    expect(r.status, r.reason).toBe('PASS');
  });
});

describe('offline-reconnect', () => {
  it('PASS: the customer tries again after the connection returns', async () => {
    const r = await runShop('offline-reconnect', NO_KEY);
    expect(r.status, r.reason).toBe('PASS');
    expect(r.trials[0]).toMatchObject({ delta: 1, retried: true });
    expect(r.trials[0]!.writes[0]!.outcome).toBe('offline');
  });
  it('PASS: the app sends once by itself, and RaadKit does not click as well', async () => {
    const r = await runShop(
      'offline-reconnect',
      `$('go').onclick=()=>say(post().catch(()=>new Promise((ok,no)=>addEventListener('online',()=>post().then(ok,no),{once:true}))))`,
    );
    expect(r.status, r.reason).toBe('PASS');
    expect(r.trials[0]).toMatchObject({ delta: 1, retried: false });
  });
  it('PASS: an app that shows an error first and sends a second after the connection returns', async () => {
    const r = await runShop(
      'offline-reconnect',
      `$('go').onclick=()=>post().then(()=>show('ok'),()=>{show('err');addEventListener('online',()=>setTimeout(()=>say(post()),800),{once:true})})`,
      { settled: { success: '#ok', error: '#err', timeoutMs: 5000, quietMs: 2000 } },
    );
    expect(r.status, r.reason).toBe('PASS');
    expect(r.trials[0]).toMatchObject({ delta: 1, retried: false, screens: ['error', 'success'] });
  });
  it('PASS: an app that waits for the connection without trying', async () => {
    const r = await runShop(
      'offline-reconnect',
      `$('go').onclick=()=>{if(navigator.onLine)return say(post());addEventListener('online',()=>say(post()),{once:true})}`,
    );
    expect(r.status, r.reason).toBe('PASS');
  });
  it('FAIL: the app queues the order and sends the queue twice', async () => {
    const r = await runShop(
      'offline-reconnect',
      `$('go').onclick=()=>say(post().catch(()=>new Promise((ok)=>addEventListener('online',()=>{post();post().then(ok)},{once:true}))))`,
    );
    expect(r.status, r.reason).toBe('FAIL');
    expect(r.trials[0]!.delta).toBe(2);
  });
  it('FAIL: the app says it worked and never sends', async () => {
    const r = await runShop('offline-reconnect', `$('go').onclick=()=>{show('ok');post().catch(()=>{})}`);
    expect(r.status, r.reason).toBe('FAIL');
    expect(r.trials[0]!.delta).toBe(0);
  });
  it('is not a FAIL when request.path is wrong', async () => {
    const r = await runShop('offline-reconnect', NO_KEY, { request: { path: '/typo' } });
    expect(r.status).toBe('UNVERIFIED');
    expect(r.reason).toContain('FAULT_NOT_TRIGGERED');
  });
});

describe('order-again', () => {
  it('PASS: two orders on purpose are two orders', async () => {
    const r = await runShop('order-again', KEY);
    expect(r.status, r.reason).toBe('PASS');
    expect(r.trials[0]).toMatchObject({ delta: 2, screens: ['success', 'success'] });
  });
  it('FAIL: the second order is dropped, and the customer is told it worked', async () => {
    const r = await runShop('order-again', KEY, {}, { dropRepeats: true });
    expect(r.status, r.reason).toBe('FAIL');
    expect(r.observed).toContain('told it worked');
  });
  it('FAIL: a saved key that is never cleared swallows the next order', async () => {
    const r = await runShop(
      'order-again',
      `const key=localStorage.k??=crypto.randomUUID();$('go').onclick=()=>say(post({key}))`,
    );
    expect(r.status, r.reason).toBe('FAIL');
  });
  it('asks for the rule when the app openly refuses the second one', async () => {
    const one = { onePerPerson: true };
    const open = await runShop('order-again', NO_KEY, {}, one);
    expect(open.status).toBe('UNVERIFIED');
    expect(open.reason).toContain('expect.second');
    const refused = await runShop('order-again', NO_KEY, { expect: { delta: 1, second: 'refused' } }, one);
    expect(refused.status, refused.reason).toBe('PASS');
    const stored = await runShop('order-again', NO_KEY, { expect: { delta: 1, second: 'stored' } }, one);
    expect(stored.status).toBe('FAIL');
  });
});

describe('what the customer is told', () => {
  const REFUSED = { onePerPerson: true };
  it('FAIL: saved once, but the last screen is an error (0.1.1 said PASS)', async () => {
    const r = await runShop('lost-response', NO_KEY, {}, REFUSED);
    expect(r.status, r.reason).toBe('FAIL');
    expect(r.trials[0]).toMatchObject({ delta: 1, screens: ['error', 'error'] });
    expect(r.observed).toContain('told it failed');
  });
  it('can be switched off', async () => {
    const r = await runShop('lost-response', NO_KEY, { expect: { delta: 1, screen: 'any' } }, REFUSED);
    expect(r.status, r.reason).toBe('PASS');
  });
});

describe('a test that could never fail', () => {
  it('lowers the confidence of a PASS when the count cannot show two', async () => {
    const r = await runShop('lost-request', NO_KEY, { repeat: 3 }, { dropRepeats: true });
    expect(r.status, r.reason).toBe('PASS');
    expect(r.confidence).toBe('low');
    expect(r.limitations.join()).toContain('could not show that');
  });
  it('proves that the count can rise twice before it trusts a PASS', async () => {
    const r = await runShop('lost-request', NO_KEY, { repeat: 3 });
    expect(r.confidence).toBe('high');
    expect(r.secondOrder).toMatchObject({ delta: 2 });
  });
});

describe('counting rows on a page', () => {
  const page = { page: '/list?e=a{{run}}', rows: 'li', ready: '#n:not(:empty)' };
  it('finds a duplicate without a JSON address', async () => {
    const r = await runShop('lost-response', NO_KEY, { probe: page });
    expect(r.status, r.reason).toBe('FAIL');
    expect(r.trials[0]!.delta).toBe(2);
  });
  it('passes a protected app', async () => {
    const r = await runShop('lost-response', KEY, { probe: page });
    expect(r.status, r.reason).toBe('PASS');
  });
  it('waits for late rows without a ready selector', async () => {
    const r = await runShop('lost-response', NO_KEY, { probe: { page: page.page, rows: 'li' } });
    expect(r.status, r.reason).toBe('FAIL');
  });
  it('refuses a page that is not filtered', async () => {
    await expect(runShop('lost-response', NO_KEY, { probe: { page: '/list', rows: 'li' } })).rejects.toThrow(
      /\{\{run\}\}/,
    );
  });
});

describe('signs of a live system', () => {
  it('stops before the submit when the API is hosted somewhere else', async () => {
    const { url, orders } = await shop(KEY, { apiHeaders: { 'cf-ray': 'abc' } });
    const { record } = await runScenario(shopScenario(url, 'lost-response'), { projectDir: tempRepo() });
    expect(record.status).toBe('BLOCKED');
    expect(record.reason).toMatch(/LIVE_SYSTEM.*cf-ray.*Cloudflare/);
    expect(orders).toHaveLength(0);
  });
  it('refuses a project with live keys, and names them without their values', async () => {
    const { url, orders } = await shop(KEY);
    const projectDir = tempRepo();
    writeFileSync(join(projectDir, '.env'), `PAY_KEY=${'sk'}_live_${'x'.repeat(24)}`);
    const refused = runScenario(shopScenario(url, 'lost-response'), { projectDir });
    await expect(refused).rejects.toMatchObject({ code: 'LIVE_SYSTEM' });
    await expect(refused).rejects.toThrow(/PAY_KEY/);
    await expect(refused).rejects.not.toThrow(/xxxx/);
    expect(orders).toHaveLength(0);
  });
});

describe('trials side by side', () => {
  it('repeats doubtful trials one at a time, and says so', async () => {
    // Fails only when two people order at the same moment. That is not what lost-request asks.
    const { url } = await shop(NO_KEY, { oneAtATime: true });
    const { record } = await runScenario(shopScenario(url, 'lost-request', { repeat: 3 }), {
      projectDir: tempRepo(),
    });
    expect(record.status, record.reason).toBe('PASS');
    expect(record.trials).toHaveLength(3);
    expect(record.limitations.join()).toContain('repeated one at a time');
  });
  it('shares one control run, and gives each scenario its own record', async () => {
    const { url } = await shop(NO_KEY);
    const seen: string[] = [];
    const results = await runScenarios(
      shopScenario(url, 'lost-response'),
      ['lost-response', 'lost-request', 'lost-request'],
      { projectDir: tempRepo(), onRecord: (r) => seen.push(r.record.id) },
    );
    expect(results.map((r) => r.record.status)).toEqual(['FAIL', 'PASS']);
    expect(results[0]!.record.fingerprint).toBe(results[1]!.record.fingerprint);
    expect(new Set(seen).size).toBe(2);
    // The first scenario already showed that the count can reach two.
    expect(results[1]!.record.secondOrder).toBeUndefined();
  });
});
