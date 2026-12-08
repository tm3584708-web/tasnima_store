/* لقطات شاشة عبر بروتوكول Chrome */
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, ...v] = a.replace(/^--/, '').split('=');
  return [k, v.join('=')];
}));

const url = args.url;
const out = args.out;
const width = Number(args.w || 1440);
const height = Number(args.h || 1000);
const full = args.full !== 'false';
const profile = args.profile || '/tmp/cdp-profile-' + Date.now();
const port = Number(args.port || 9333);
const waitMs = Number(args.wait || 2200);
const reduceMotion = args.motion !== 'on';

const chrome = spawn('google-chrome', [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--remote-debugging-port=' + port, '--user-data-dir=' + profile,
  '--no-first-run', '--no-default-browser-check', 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function version() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch('http://127.0.0.1:' + port + '/json/version');
      if (r.ok) return await r.json();
    } catch (e) { /* retry */ }
    await sleep(200);
  }
  throw new Error('chrome did not start');
}

await version();
const t = await fetch('http://127.0.0.1:' + port + '/json/new?about:blank', { method: 'PUT' }).then((r) => r.json());
const ws = new WebSocket(t.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg.result || msg.error); pending.delete(msg.id); }
});
await new Promise((r) => ws.addEventListener('open', r));
function send(method, params) {
  return new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
}

await send('Page.enable');
await send('Network.enable');
if (args.cookie) {
  const [name, ...rest] = args.cookie.split('=');
  await send('Network.setCookie', { name, value: rest.join('='), domain: 'localhost', path: '/', httpOnly: true });
}
await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reduceMotion ? 'reduce' : 'no-preference' }] });
await send('Page.navigate', { url });
await sleep(waitMs);
if (args.then) { await send('Page.navigate', { url: args.then }); await sleep(waitMs); }
let clip;
if (full) {
  const m = await send('Page.getLayoutMetrics');
  const size = m.cssContentSize || m.contentSize;
  clip = { x: 0, y: 0, width: Math.ceil(size.width), height: Math.min(Math.ceil(size.height), 20000), scale: 1 };
}
const shot = await send('Page.captureScreenshot', Object.assign({ format: 'png' }, clip ? { clip, captureBeyondViewport: true } : {}));
if (!shot || !shot.data) throw new Error('screenshot failed: ' + JSON.stringify(shot));
fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));
console.log(out, 'ok');
ws.close();
chrome.kill('SIGTERM'); await sleep(600);
process.exit(0);
