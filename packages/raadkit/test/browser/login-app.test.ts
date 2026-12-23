import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { runScenario } from '../../src/engine/run.js';
import { tempRepo } from '../helpers.js';

// Unlike the demo: login, cookies, an API on another port, CORS preflight, a path parameter, a numeric count, PUT.
const servers: Server[] = [];
const listen = async (h: RequestListener) => {
  const s = createServer(h);
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  servers.push(s);
  return (s.address() as AddressInfo).port;
};
let web: number;
let api: number;
let seats = 0;
let password = '';
beforeAll(async () => {
  process.env['RAADKIT_LOGIN_PASSWORD'] = 'correct horse';
  api = await listen((req, res) => {
    const cors = {
      'access-control-allow-origin': req.headers.origin ?? '*',
      'access-control-allow-credentials': 'true',
      'access-control-allow-methods': 'PUT',
      'access-control-allow-headers': 'content-type,x-app',
    };
    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors);
      return void res.end();
    }
    if (!req.headers.cookie?.includes('sid=ok')) {
      res.writeHead(302, { location: '/login' });
      return void res.end();
    }
    if (req.method === 'PUT') seats += 2;
    res.writeHead(200, { ...cors, 'content-type': 'application/json' });
    res.end(JSON.stringify({ data: { total: seats } }));
  });
  web = await listen((req, res) => {
    if (req.method === 'POST') {
      let body = '';
      req
        .on('data', (c) => (body += c))
        .on('end', () => {
          password = new URLSearchParams(body).get('password') ?? '';
          res.writeHead(303, {
            location: '/seats',
            ...(password === 'correct horse' ? { 'set-cookie': 'sid=ok; Path=/' } : {}),
          });
          res.end();
        });
      return;
    }
    res.setHeader('content-type', 'text/html');
    res.end(
      req.url === '/login'
        ? '<form method="post"><input name="password" type="password"><button>Sign in</button></form>'
        : `<h1>Seats</h1><button data-testid="book">Book 2</button><div class="toast"></div><script>
         document.querySelector('button').onclick=async()=>{const t=document.querySelector('.toast');t.className='toast';t.textContent='';
         try{await fetch('http://127.0.0.1:${api}/events/42/seats',{method:'PUT',credentials:'include',headers:{'x-app':'1'}});t.className='toast ok';t.textContent='Booked'}
         catch{t.className='toast bad';t.textContent='Try again'}}</script>`,
    );
  });
});
afterAll(() =>
  servers.forEach((s) => {
    s.closeAllConnections();
    s.close();
  }),
);

it('works with login, cookies and an API on another port', async () => {
  const spec = {
    scenario: 'lost-response',
    target: `http://127.0.0.1:${web}/seats`,
    repeat: 1,
    login: {
      url: `http://127.0.0.1:${web}/login`,
      steps: [
        { fill: 'input[name=password]', value: { env: 'RAADKIT_LOGIN_PASSWORD' } },
        { click: 'button' },
      ],
      done: 'h1',
    },
    submit: '[data-testid=book]',
    request: { method: 'PUT', path: '/events/*/seats' },
    settled: { success: '.toast.ok', error: '.toast.bad' },
    probe: { get: `http://127.0.0.1:${api}/events/42/seats`, count: '$.data.total' },
    expect: { delta: 2 },
  };
  const { record } = await runScenario(spec, { projectDir: tempRepo() });
  expect(record.baseline?.error).toBeUndefined();
  expect(record.status, record.reason).toBe('FAIL');
  expect(record.trials[0]).toMatchObject({ delta: 4, screens: ['error', 'success'] });
  const { login: _login, ...anonymous } = spec;
  const second = await runScenario(anonymous, { projectDir: tempRepo() });
  expect(second.record.reason).toMatch(/PROBE_FAILED.*login/);
});
