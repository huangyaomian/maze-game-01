// Reproduce the four entry screenshots via Chrome DevTools Protocol:
// real renders of the game's own ?shot= scenes (deterministic simulated
// walks) at 1280x720, saved as PNGs in /tmp/dawn-shots for JPEG conversion
// by tools/shot.sh. Usage: node tools/shot.mjs [seed]
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const seed = process.argv[2] || '7';
const chrome = process.env.CHROME || '/opt/meta-chromium/chrome';
const PORT = 9333;

// This VM's Chromium refuses to start without a WebGL domain policy file.
writeFileSync('/tmp/webgl-domains.txt', 'hatch-webgl-allowed-domains-v1\nexample.com\n');
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
const policySha = createHash('sha256')
  .update(readFileSync('/tmp/webgl-domains.txt')).digest('hex');

mkdirSync('/tmp/dawn-shots', { recursive: true });
const proc = spawn(chrome, [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
  '--hide-scrollbars', '--user-data-dir=/tmp/chrome-dawn-shots',
  '--hatch-webgl-allowed-domains-file=/tmp/webgl-domains.txt',
  '--hatch-webgl-allowed-domains-sha256=' + policySha,
  '--remote-debugging-port=' + PORT,
  '--window-size=1280,720', 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitForPage() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch('http://127.0.0.1:' + PORT + '/json/list');
      const targets = await res.json();
      const page = targets.find((t) => t.type === 'page');
      if (page) return page;
    } catch { /* chrome not up yet */ }
    await sleep(250);
  }
  throw new Error('chrome did not start');
}

const page = await waitForPage();
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.onopen = resolve; ws.onerror = reject;
});
let nextId = 1;
const pending = new Map();
ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(JSON.stringify(msg.error)));
    else resolve(msg.result);
  }
};
function send(method, params) {
  const id = nextId++;
  ws.send(JSON.stringify({ id, method, params: params || {} }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', {
  width: 1280, height: 720, deviceScaleFactor: 1, mobile: false,
});

const scenes = [
  ['start', '1-start'], ['play', '2-play'], ['map', '3-map'], ['end', '4-end'],
];
for (const [scene, name] of scenes) {
  const url = 'file://' + join(root, 'game', 'index.html') +
    '?shot=' + scene + '&seed=' + seed;
  await send('Page.navigate', { url });
  // Wait until the game signals its deterministic frame is rendered.
  let ready = false;
  for (let i = 0; i < 80 && !ready; i++) {
    const res = await send('Runtime.evaluate', {
      expression: 'window.__shotReady === true', returnByValue: true,
    });
    ready = !!(res.result && res.result.value);
    if (!ready) await sleep(150);
  }
  if (!ready) throw new Error('shot not ready: ' + scene);
  await sleep(250);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('/tmp/dawn-shots/' + name + '.png',
    Buffer.from(shot.data, 'base64'));
  console.log('captured', name);
}
ws.close();
proc.kill();
