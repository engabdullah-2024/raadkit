import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach } from 'vitest';
import { runScenario } from '../../src/engine/run.js';
import { tempRepo } from '../helpers.js';

const open: Server[] = [];
afterEach(() =>
  open.splice(0).forEach((s) => {
    s.closeAllConnections();
    s.close();
  }),
);
export interface ShopOptions {
  /** Refuse a second order from the same person with 409. */
  onePerPerson?: boolean;
  /** Answer a second order from the same person with 200, but store nothing. */
  dropRepeats?: boolean;
  /** Refuse an order within a second of someone else's order. */
  oneAtATime?: boolean;
  /** Extra headers on every API reply. */
  apiHeaders?: Record<string, string>;
}
export interface Shop {
  url: string;
  orders: { e: string; key?: string }[];
}

/** A shop whose page script is the test case. A known key is stored once. /list renders the orders as a page. */
export async function shop(client: string, options: ShopOptions = {}): Promise<Shop> {
  const orders: Shop['orders'] = [];
  let last = { e: '', at: 0 };
  const server = createServer((req, res) => {
    const url = new URL(req.url!, 'http://x');
    let raw = '';
    req.on('data', (d) => (raw += d));
    req.on('end', () => {
      const json = (status: number, body: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json', ...options.apiHeaders });
        res.end(JSON.stringify(body));
      };
      const mine = () => orders.filter((o) => o.e === url.searchParams.get('e'));
      if (url.pathname === '/orders' && req.method === 'GET') return json(200, { orders: mine() });
      if (url.pathname === '/list') {
        res.writeHead(200, { 'content-type': 'text/html' });
        // The rows arrive late, as in a client-rendered app.
        return void res.end(`<!doctype html><p id="n"></p><ul id="l"></ul><script>setTimeout(async()=>{
const r=await (await fetch('/orders'+location.search)).json();
for(const o of r.orders){const li=document.createElement('li');li.textContent=o.e;l.append(li)}document.getElementById('n').textContent=r.orders.length+' orders'},400)</script>`);
      }
      if (req.method === 'GET') {
        res.writeHead(200, { 'content-type': 'text/html' });
        return void res.end(`<!doctype html><input id="e"><button id="go">Order</button>
<p id="ok" hidden>Order confirmed</p><p id="err" hidden>Failed, try again</p><script>
const $=(i)=>document.getElementById(i);
const show=(k)=>{$('ok').hidden=k!=='ok';$('err').hidden=k!=='err'};
const post=(o={},init={})=>fetch('/orders',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({e:$('e').value,...o}),...init}).then(r=>{if(!r.ok)throw r});
const say=(p)=>p.then(()=>show('ok'),()=>show('err'));
${client}</script>`);
      }
      const { e, key } = JSON.parse(raw || '{}') as { e: string; key?: string };
      const known = (key && orders.some((o) => o.key === key)) || false;
      const again = !known && orders.some((o) => o.e === e);
      if (options.oneAtATime && last.e !== e && Date.now() - last.at < 1000) return json(429, {});
      last = { e, at: Date.now() };
      if (again && options.onePerPerson) return json(409, {});
      if (!known && !(again && options.dropRepeats)) orders.push({ e, ...(key ? { key } : {}) });
      json(200, {});
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  open.push(server);
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, orders };
}

export const shopScenario = (url: string, scenario: string, extra: Record<string, unknown> = {}) => ({
  scenario,
  target: url,
  prepare: [{ fill: '#e', value: 'a{{run}}' }],
  submit: '#go',
  request: { path: '/orders' },
  settled: { success: '#ok', error: '#err', timeoutMs: 5000, quietMs: 300 },
  probe: { get: '/orders?e=a{{run}}', count: '$.orders' },
  repeat: 1,
  ...extra,
});

export async function runShop(
  scenario: string,
  client: string,
  extra: Record<string, unknown> = {},
  options: ShopOptions = {},
) {
  const { url } = await shop(client, options);
  return (await runScenario(shopScenario(url, scenario, extra), { projectDir: tempRepo() })).record;
}
