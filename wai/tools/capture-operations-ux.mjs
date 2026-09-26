import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [widthText, heightText, output] = process.argv.slice(2);
const width = Number(widthText), height = Number(heightText);
if (!Number.isInteger(width) || !Number.isInteger(height) || !output) throw new Error('usage: capture-operations-ux.mjs WIDTH HEIGHT OUTPUT');
const executable = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const profile = join(tmpdir(), `wai-operations-capture-${process.pid}-${width}`);
await mkdir(profile, { recursive: true });
const browser = spawn(executable, ['--headless=new', '--disable-gpu', '--remote-debugging-port=9333', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
try {
  let target;
  for (let attempt = 0; attempt < 40; attempt++) {
    try { target = (await (await fetch('http://127.0.0.1:9333/json')).json()).find(item => item.type === 'page'); if (target) break; } catch {}
    await wait(100);
  }
  if (!target) throw new Error('Edge CDP unavailable');
  const socket = new WebSocket(target.webSocketDebuggerUrl); await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let id = 0; const pending = new Map(); socket.onmessage = event => { const message = JSON.parse(event.data); if (message.id && pending.has(message.id)) { pending.get(message.id)(message); pending.delete(message.id); } };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const requestId = ++id; pending.set(requestId, message => message.error ? reject(new Error(message.error.message)) : resolve(message.result)); socket.send(JSON.stringify({ id: requestId, method, params })); });
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
  await send('Page.navigate', { url: 'http://127.0.0.1:8765/test/fixtures/operations-ux.html' }); await wait(1200);
  const measurement = await send('Runtime.evaluate', { expression: '({innerWidth,innerHeight,scrollWidth:document.documentElement.scrollWidth})', returnByValue: true });
  const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(output, Buffer.from(screenshot.data, 'base64')); socket.close();
  process.stdout.write(JSON.stringify(measurement.result.value));
} finally { browser.kill(); }
