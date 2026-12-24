// Checks the temporary public HTTPS address from this computer, then runs a short emulated session over it.
// It starts and stops its own tunnel. The headset itself still has to be tested by a person.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

// Test events go to a new temporary folder. The headset log is never read, renamed or deleted here.
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kvr2-tunnel-'));
const launcher = spawn(process.execPath, ['tools/start-with-tunnel.mjs'], { cwd: root, env: { ...process.env, PORT: '18445', P15_LOG_FILE: path.join(tempDir, 'tunnel-events.jsonl') }, stdio: ['ignore', 'pipe', 'pipe'] });
let output = '';
launcher.stdout.on('data', (d) => { output += d; });
launcher.stderr.on('data', (d) => { output += d; });
const started = Date.now();
let address;
while (!address && Date.now() - started < 60000) {
  address = output.match(/(https:\/\/[a-z0-9-]+\.trycloudflare\.com)\/\?t=([0-9a-f]+)/);
  if (!address) await new Promise((r) => setTimeout(r, 500));
}
if (!address) { console.log('FAIL  no tunnel address within 60 s\n' + output.slice(-800)); launcher.kill(); process.exit(1); }
const base = address[1];
const token = address[2];
console.log('tunnel host:', new URL(base).hostname.replace(/^[^-]+-/, '***-'));

// The edge needs a moment before the new name resolves everywhere.
let health = '';
for (let i = 0; i < 90 && health !== 'ok'; i++) {
  health = await fetch(base + '/health').then((r) => r.text()).catch(() => '');
  if (health !== 'ok') await new Promise((r) => setTimeout(r, 1500));
}
check('public HTTPS address answers (certificate accepted by Node\'s trust store)', health === 'ok', `after ~${Math.round((Date.now() - started) / 1000)} s`);

const certInfo = await new Promise((resolve) => {
  const socket = tls.connect({ host: new URL(base).hostname, port: 443, servername: new URL(base).hostname }, () => {
    const c = socket.getPeerCertificate();
    resolve({ authorized: socket.authorized, proto: socket.getProtocol(), issuer: c.issuer?.O, validTo: c.valid_to });
    socket.end();
  });
  socket.on('error', (e) => resolve({ error: e.message }));
});
check('TLS certificate chain is trusted and current', certInfo.authorized === true, JSON.stringify(certInfo));

const page = await fetch(base + '/').then((r) => r.text());
check('trial page is served', page.includes('P-15 WebXR hand-tracking trial'));
const threeStatus = await fetch(base + '/vendor/three/build/three.module.js').then((r) => r.status);
check('Three.js module is served by the trial itself (no third-party CDN)', threeStatus === 200);
const traversal = await fetch(base + '/vendor/three/../../server.js').then((r) => r.status);
const envProbe = await fetch(base + '/package.json').then((r) => r.status);
check('files outside the allowed folders are not served', traversal === 404 && envProbe === 404, `traversal=${traversal}, package.json=${envProbe}`);
const badLog = await fetch(base + '/log?t=wrong', { method: 'POST', body: '{}' }).then((r) => r.status);
const goodLog = await fetch(`${base}/log?t=${token}`, { method: 'POST', body: JSON.stringify({ type: 'tunnel_check' }) }).then((r) => r.status);
check('log endpoint rejects a wrong token and accepts the right one', badLog === 403 && goodLog === 204, `${badLog}/${goodLog}`);

// Short emulated session over the public address (a real, non-localhost HTTPS origin).
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const tab = await browser.newPage();
await tab.addInitScript({ path: path.join(root, 'node_modules/iwer/build/iwer.js') });
await tab.addInitScript(() => { const d = new window.IWER.XRDevice(window.IWER.metaQuest2); d.installRuntime({ forceInstall: true }); window.__device = d; });
await tab.goto(`${base}/?t=${token}`);
await tab.waitForFunction(() => window.__p15 && document.querySelector('#vr-slot button'), null, { timeout: 20000 });
const diag = await tab.textContent('#diag');
check('over the public address the page is a secure context', /Secure context.*: true/.test(diag) && /https:\/\//.test(diag), diag.split('\n')[1]);
await tab.evaluate(() => { const d = window.__device; d.primaryInputMode = 'hand'; ['left', 'right'].forEach((s) => { d.hands[s].connected = true; }); });
await tab.click('#vr-slot button');
await tab.waitForFunction(() => window.__p15.renderer.xr.isPresenting, null, { timeout: 15000 });
check('emulated immersive session starts over the public address', true);
await browser.close();

launcher.kill();
fs.rmSync(tempDir, { recursive: true, force: true }); // only the folder this run created
const failed = results.filter((r) => !r.ok).length;
fs.mkdirSync(path.join(root, 'test', 'e2e', 'output'), { recursive: true });
fs.writeFileSync(path.join(root, 'test', 'e2e', 'output', 'tunnel-results.json'), JSON.stringify({ when: new Date().toISOString(), cloudflared: '2026.12.2', passed: results.length - failed, failed, results }, null, 2));
console.log(`\n${results.length - failed}/${results.length} tunnel checks passed`);
process.exit(failed ? 1 : 0);
