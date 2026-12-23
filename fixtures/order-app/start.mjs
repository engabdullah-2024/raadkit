// Usage: node fixtures/order-app/start.mjs [variant] [port]
import { startOrderApp } from './server.mjs';
const [variant = 'unprotected', port = '4310'] = process.argv.slice(2);
const app = await startOrderApp({ variant, port: Number(port) });
console.log(`Order demo (${variant}) running at ${app.url}`);
