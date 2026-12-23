// Demo order app with a deliberate reliability defect. Local test data only.
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

/** Four versions of the same form. Only the last one is correct. */
export const VARIANTS = ['unprotected', 'disabled-button', 'memory-key', 'persisted-key'];

const page = (variant) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Order demo: ${variant}</title><link rel="icon" href="data:,">
<style>
  body{font:16px/1.5 system-ui,sans-serif;color:#0a0a0b;background:#fafafa;margin:0;display:grid;place-items:center;min-height:100vh}
  main{background:#fff;border:1px solid #e4e4e7;border-radius:12px;padding:32px;width:min(360px,calc(100vw - 96px))}
  h1{font-size:22px;margin:0 0 4px}p{margin:0 0 20px;color:#52525b}label{display:block;font-weight:600;margin-bottom:6px}
  input{font:inherit;width:100%;box-sizing:border-box;padding:10px;border:1px solid #a1a1aa;border-radius:8px;margin-bottom:16px}
  button{font:inherit;font-weight:600;width:100%;padding:12px;border:0;border-radius:8px;background:#c4f82a;color:#0a0a0b;cursor:pointer}
  button:disabled{opacity:.5}[role]{margin:16px 0 0}[role=alert]{color:#b91c1c}[role=status]{color:#166534}
</style></head><body><main>
<h1>Coffee beans, 1 kg</h1><p>Variant: ${variant}</p>
<form id="form"><label for="email">Email</label><input id="email" type="email" required>
<button id="submit" type="submit">Place order</button></form>
<p id="error" role="alert" hidden></p><p id="done" role="status" hidden></p>
</main><script type="module">
const variant = ${JSON.stringify(variant)};
const $ = (id) => document.getElementById(id);
const show = (id, text) => { $('error').hidden = true; $('done').hidden = true; if (id) { $(id).hidden = false; $(id).textContent = text; } };
let memoryKey = null;
function idempotencyKey() {
  if (variant === 'memory-key') return (memoryKey ??= crypto.randomUUID());
  if (variant === 'persisted-key') {
    const saved = sessionStorage.getItem('order-key') ?? crypto.randomUUID();
    sessionStorage.setItem('order-key', saved);
    return saved;
  }
  return null;
}
$('form').addEventListener('submit', async (event) => {
  event.preventDefault();
  show();
  if (variant === 'disabled-button') $('submit').disabled = true;
  const key = idempotencyKey();
  try {
    const response = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(key ? { 'idempotency-key': key } : {}) },
      body: JSON.stringify({ email: $('email').value }),
    });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    memoryKey = null;
    sessionStorage.removeItem('order-key');
    show('done', 'Order confirmed. Thank you.');
  } catch {
    show('error', 'Something went wrong. Please try again.');
  } finally {
    $('submit').disabled = false;
  }
});
</script></body></html>`;

/** Starts the app on 127.0.0.1. Pass dataFile to keep orders on disk. */
export async function startOrderApp({ variant = 'unprotected', port = 0, dataFile } = {}) {
  if (!VARIANTS.includes(variant))
    throw new Error(`Unknown variant "${variant}". Use: ${VARIANTS.join(', ')}`);
  let orders = dataFile && existsSync(dataFile) ? JSON.parse(readFileSync(dataFile, 'utf8')) : [];
  const save = () => dataFile && writeFileSync(dataFile, JSON.stringify(orders, null, 2));
  const json = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(page(variant));
    }
    if (url.pathname !== '/api/orders') return json(res, 404, { error: 'not found' });
    if (req.method === 'GET') {
      const email = url.searchParams.get('email');
      return json(res, 200, { orders: orders.filter((o) => !email || o.email === email) });
    }
    if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' });
    try {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const { email } = JSON.parse(raw);
      const key = req.headers['idempotency-key'] ?? null;
      const existing = key && orders.find((o) => o.key === key);
      if (existing) return json(res, 200, { id: existing.id });
      const order = { id: randomUUID(), email, key };
      orders = [...orders, order];
      save();
      return json(res, 201, { id: order.id });
    } catch {
      return json(res, 400, { error: 'invalid body' });
    }
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    orders: () => orders,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(resolve);
      }),
  };
}
