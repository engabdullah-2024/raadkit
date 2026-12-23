// THROWAWAY feasibility check for Phase 0. Not product code, do not ship.
// Run: npm i playwright-core@1.66.1 && node lost-response-spike.mjs   (needs Google Chrome installed)
import http from 'node:http'; import {chromium} from 'playwright-core';
const page=(v)=>`<!doctype html><button id=b>Place order</button><p id=s></p><script>
const V=${JSON.stringify(v)};let k=null;
const key=()=>{if(V==='key-memory')return k??=crypto.randomUUID();if(V==='key-persisted'){let x=sessionStorage.k;if(!x)sessionStorage.k=x=crypto.randomUUID();return x}return crypto.randomUUID()};
b.onclick=async()=>{if(V==='disable-button')b.disabled=true;s.textContent='sending';
try{const r=await fetch('/orders',{method:'POST',headers:{'idempotency-key':key()},body:'{}'});if(!r.ok)throw 0;s.textContent='ok';sessionStorage.removeItem('k');k=null}
catch{s.textContent='error'}finally{b.disabled=false}}</script>`;
const browser=await chromium.launch({channel:'chrome',args:process.platform==='linux'?['--no-sandbox']:[]});
async function trial(v,fault,reload){let orders=[],seen=new Map(),hits=0;
 const srv=http.createServer((q,r)=>{if(q.method==='POST'){hits++;const k=q.headers['idempotency-key'];if(!seen.has(k)){seen.set(k,1);orders.push(k)}r.writeHead(201);return r.end('{}')}
  r.setHeader('content-type','text/html');r.end(page(v))}).listen(0,'127.0.0.1');await new Promise(r=>srv.once('listening',r));
 const ctx=await browser.newContext(),p=await ctx.newPage();let fired=0;
 await p.route('**/orders',async rt=>{if(fault!=='none'&&!fired++){ if(fault==='after-commit')await rt.fetch(); return rt.abort('connectionreset')}return rt.continue()});
 const url=`http://127.0.0.1:${srv.address().port}/`;await p.goto(url);
 const sub=async()=>{await p.click('#b');await p.waitForFunction(()=>['ok','error'].includes(s.textContent));return p.textContent('#s')};
 const ui=[await sub()];if(ui[0]==='error'){if(reload)await p.reload();ui.push(await sub())}
 await ctx.close();srv.close();return JSON.stringify({ui,hits,orders:orders.length})}
const cases=[['none','none',0],['none','before-send',0],['none','after-commit',0],['disable-button','after-commit',0],['key-memory','after-commit',0],['key-memory','after-commit',1],['key-persisted','after-commit',0],['key-persisted','after-commit',1]];
for(const[v,f,r]of cases){const c={};const t=Date.now();for(let i=0;i<20;i++){const o=await trial(v,f,r);c[o]=(c[o]||0)+1}console.log(v.padEnd(15),f.padEnd(13),r?'reload':'      ',JSON.stringify(c),((Date.now()-t)/20|0)+'ms')}
await browser.close();
