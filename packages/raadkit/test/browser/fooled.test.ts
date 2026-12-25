import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { runScenario } from '../../src/engine/run.js';
import { tempRepo } from '../helpers.js';

// Apps built to fool RaadKit. 0.1.0 gave the wrong answer for the ones marked "0.1.0 said".
const open: Server[] = [];
afterEach(() =>
  open.splice(0).forEach((s) => {
    s.closeAllConnections();
    s.close();
  }),
);

interface Body {
  e?: string;
  key?: string;
  query?: string;
  operationName?: string;
  variables?: Body;
}

/** A shop with one write address. `client` is the page script. A known key is stored once. */
async function shop(client: string) {
  const orders: { e: string; key: string | undefined }[] = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url!, 'http://x');
    let raw = '';
    req.on('data', (d) => (raw += d));
    req.on('end', () => {
      const json = (status: number, body: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(body));
      };
      if (url.pathname === '/orders')
        return json(200, { orders: orders.filter((o) => o.e === url.searchParams.get('e')) });
      if (req.method === 'GET') {
        res.writeHead(200, { 'content-type': 'text/html' });
        return void res.end(`<!doctype html><input id="e"><button id="go">Order</button>
<p id="ok" hidden>Order confirmed</p><p id="err" hidden>Failed, try again</p><script>
const $=(i)=>document.getElementById(i);
const show=(k)=>{$('ok').hidden=k!=='ok';$('err').hidden=k!=='err'};
const post=(o,h={})=>fetch('/graphql',{method:'POST',headers:{'content-type':'application/json',...h},body:JSON.stringify(o)}).then(r=>{if(!r.ok)throw r});
const order=(more)=>({operationName:'PlaceOrder',query:'mutation PlaceOrder { placeOrder }',variables:{e:$('e').value,...more}});
const gql=(kind,name)=>({operationName:name,query:kind+' '+name+' { x }'});
const say=(p)=>p.then(()=>show('ok'),()=>show('err'));
${client}</script>`);
      }
      const body = JSON.parse(raw || '{}') as Body;
      const input = body.variables ?? body;
      const key = input.key ?? (req.headers['idempotency-key'] as string | undefined);
      if (input.e && !(key && orders.some((o) => o.key === key))) orders.push({ e: input.e, key });
      json(200, {});
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  open.push(server);
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, orders };
}

async function run(
  client: string,
  { quietMs = 300, operation }: { quietMs?: number | 'default'; operation?: string } = {},
  scenario = 'lost-response',
) {
  const { url } = await shop(client);
  const { record } = await runScenario(
    {
      scenario,
      target: url,
      prepare: [{ fill: '#e', value: 'a{{run}}' }],
      submit: '#go',
      request: { path: '/graphql', ...(operation ? { operation } : {}) },
      settled: {
        success: '#ok',
        error: '#err',
        timeoutMs: 5000,
        ...(quietMs === 'default' ? {} : { quietMs }),
      },
      probe: { get: '/orders?e=a{{run}}', count: '$.orders' },
      repeat: 1,
    },
    { projectDir: tempRepo() },
  );
  return record;
}
const CLICK = `$('go').onclick=()=>say(post(order()))`;

describe('the fault hits the submitted write', () => {
  it('ignores a matching request sent while the page loads (0.1.0 said PASS)', async () => {
    const r = await run(`post({op:'view'}).catch(()=>{});${CLICK}`);
    expect(r.status, r.reason).toBe('FAIL');
    expect(r.trials[0]!.delta).toBe(2);
    expect(r.trials[0]!.writes.map((w) => [w.outcome, w.beforeSubmit ?? false])).toEqual([
      ['delivered', true],
      ['response-dropped', false],
      ['delivered', false],
    ]);
  });
  it('still passes a protected shop that sends one on load', async () => {
    const r = await run(
      `post({op:'view'}).catch(()=>{});const key=crypto.randomUUID();$('go').onclick=()=>say(post(order({key})))`,
    );
    expect(r.status, r.reason).toBe('PASS');
  });
  it('does not treat a GraphQL query as a write', async () => {
    const r = await run(`$('go').onclick=()=>{post(gql('query','Cart')).catch(()=>{});say(post(order()))}`);
    expect(r.status, r.reason).toBe('FAIL');
  });
  const busy = `$('go').onclick=async()=>{await post(gql('mutation','Track')).catch(()=>{});say(post(order()))}`;
  it('asks which GraphQL operation to disturb when several match', async () => {
    const r = await run(busy);
    expect(r.status).toBe('BLOCKED');
    expect(r.reason).toMatch(/AMBIGUOUS_REQUEST.*Track.*PlaceOrder.*request\.operation/);
  });
  it('disturbs only the named operation', async () => {
    const r = await run(busy, { operation: 'PlaceOrder' });
    expect(r.status, r.reason).toBe('FAIL');
  });
  it('says so when the named operation is never sent', async () => {
    const r = await run(CLICK, { operation: 'PlaceOrdr' });
    expect(r.status).toBe('UNVERIFIED');
    expect(r.reason).toMatch(/FAULT_NOT_TRIGGERED.*PlaceOrdr/);
  });
});

describe('late writes', () => {
  const background = (key: string) =>
    `$('go').onclick=()=>{show('ok');const o=order(${key});post(o).catch(()=>setTimeout(()=>post(o),2500))}`;
  it('waits long enough by default to see a background retry (0.1.0 said PASS)', async () => {
    const r = await run(background(''), { quietMs: 'default' });
    expect(r.spec.settled.quietMs).toBe(3000);
    expect(r.status, r.reason).toBe('FAIL');
    expect(r.trials[0]).toMatchObject({ delta: 2, screens: ['success'] });
    expect(r.limitations.join()).toContain('3 s');
  });
  it('passes a background retry that carries a key', async () => {
    const r = await run(background('{key:crypto.randomUUID()}'), { quietMs: 'default' });
    expect(r.status, r.reason).toBe('PASS');
    expect(r.trials[0]!.notes.join()).toContain('recovered by itself');
    expect(r.limitations.join()).toContain('second order that the customer wants');
  });
  it('does not call it recovery when nothing was sent again', async () => {
    const r = await run(`$('go').onclick=()=>{show('ok');post(order()).catch(()=>{})}`, {}, 'lost-request');
    expect(r.status).toBe('FAIL');
    expect(r.trials[0]).toMatchObject({ delta: 0 });
    expect(r.trials[0]!.notes.join()).not.toContain('recovered');
  });
  it('records a last screen that changes while it watches', async () => {
    const r = await run(
      `$('go').onclick=()=>{const o=order({key:crypto.randomUUID()});post(o).then(()=>show('ok'),()=>{$('go').disabled=true;show('err');setTimeout(()=>say(post(o)),4200)})}`,
      { quietMs: 2000 },
    );
    expect(r.status, r.reason).toBe('PASS');
    expect(r.trials[0]!.screens).toEqual(['error', 'success']);
  });
  it('does not pass an app that never stops sending', async () => {
    const r = await run(
      `setInterval(()=>post(gql('mutation','PlaceOrder')).catch(()=>{}),150);const key=crypto.randomUUID();$('go').onclick=()=>say(post(order({key})))`,
    );
    expect(r.status).not.toBe('PASS');
    expect(r.reason).toContain('NEVER_QUIET');
  });
});

describe('a button that is not ready yet', () => {
  // Something covers the button for 4 seconds, such as a toast or a slow computer.
  const cover = `const cover=()=>{const d=document.createElement('div');d.style='position:fixed;inset:0';document.body.append(d);setTimeout(()=>d.remove(),4000)};`;
  it('waits before the first submit', async () => {
    const r = await run(`${cover}cover();${CLICK}`);
    expect(r.status, r.reason).toBe('FAIL');
  });
  it('waits before the retry, instead of passing without one', async () => {
    const r = await run(
      `${cover}$('go').onclick=()=>post(order()).then(()=>show('ok'),()=>{show('err');cover()})`,
    );
    expect(r.status, r.reason).toBe('FAIL');
    expect(r.trials[0]).toMatchObject({ retried: true, delta: 2 });
  });
  it('does not pass when it could never retry on a button that looks usable', async () => {
    const r = await run(
      `$('go').onclick=()=>post(order()).then(()=>show('ok'),()=>{show('err');const d=document.createElement('div');d.style='position:fixed;inset:0';document.body.append(d)})`,
    );
    expect(r.status).toBe('UNVERIFIED');
    expect(r.reason).toContain('STEP_FAILED');
  });
  it('does not order again after the app recovered while the user waited', async () => {
    const r = await run(
      `$('go').onclick=()=>{const o=order({key:crypto.randomUUID()});$('go').disabled=true;const ok=()=>{show('ok');$('go').disabled=false};post(o).then(ok,()=>{show('err');setTimeout(()=>post(o).then(ok),2000)})}`,
    );
    expect(r.status, r.reason).toBe('PASS');
    expect(r.trials[0]).toMatchObject({ retried: false, delta: 1, screens: ['error', 'success'] });
  });
});

describe('idempotency keys', () => {
  it('sees a key in the body (0.1.0 said "no-key")', async () => {
    const r = await run(
      `const idempotencyKey=crypto.randomUUID();$('go').onclick=()=>say(post(order({key:idempotencyKey,idempotencyKey})))`,
    );
    const [a, b] = r.trials[0]!.writes;
    expect(a).toMatchObject({ keyIn: 'body', idempotencyKey: expect.stringMatching(/^[0-9a-f]{8}$/) });
    expect(b!.idempotencyKey).toBe(a!.idempotencyKey);
  });
  it('sees a key in a header', async () => {
    const r = await run(`$('go').onclick=()=>say(post(order(),{'idempotency-key':'k'+Math.random()}))`);
    expect(r.status).toBe('FAIL');
    expect(r.trials[0]!.writes[0]).toMatchObject({ keyIn: 'header' });
    expect(new Set(r.trials[0]!.writes.map((w) => w.idempotencyKey)).size).toBe(2);
  });
});
