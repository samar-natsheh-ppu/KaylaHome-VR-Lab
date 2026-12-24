// End-to-end test in an EMULATED Meta Quest 2 (Meta's IWER runtime inside desktop Chrome).
// This proves the app logic and WebXR code path. It is NOT evidence about the real headset.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import * as THREE from 'three';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = 18443;
const TOKEN = 'e2etoken';
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

// Test events go to a new temporary folder. The headset log is never read, renamed or deleted here.
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kvr2-e2e-'));
const logFile = path.join(tempDir, 'emulated-events.jsonl');

const server = spawn(process.execPath, ['server.js'], { cwd: root, env: { ...process.env, PORT: String(PORT), P15_TOKEN: TOKEN, P15_LOG_FILE: logFile }, stdio: 'pipe' });
await new Promise((resolve) => server.stdout.on('data', (d) => String(d).includes('trial server') && resolve()));

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
const consoleErrors = [];
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));

await page.addInitScript({ path: path.join(root, 'node_modules/iwer/build/iwer.js') });
await page.addInitScript(() => {
  const device = new window.IWER.XRDevice(window.IWER.metaQuest2);
  device.installRuntime({ forceInstall: true });
  window.__device = device;
});

await page.goto(`http://127.0.0.1:${PORT}/?t=${TOKEN}`);
try { await page.waitForFunction(() => window.__p15 && document.querySelector('#vr-slot button'), null, { timeout: 15000 }); } catch (e) { console.log('SETUP FAILED. console errors:', consoleErrors, '\npage text:', await page.textContent('body').catch(() => '?')); await browser.close(); server.kill(); process.exit(2); }

const diag = await page.textContent('#diag');
check('page is a secure context', /Secure context.*: true/.test(diag));
check('immersive-vr reported as supported (emulated Quest 2)', /immersive-vr supported: true/.test(diag));

// Hands only: make hands the primary input and connect both.
const handSetup = await page.evaluate(() => {
  const d = window.__device;
  d.primaryInputMode = 'hand';
  for (const side of ['left', 'right']) { if (d.hands[side]) d.hands[side].connected = true; }
  if (d.controllers) for (const side of ['left', 'right']) if (d.controllers[side]) d.controllers[side].connected = false;
  return { mode: d.primaryInputMode, hands: Object.keys(d.hands).filter((s) => d.hands[s]), handsConnected: ['left', 'right'].map((s) => d.hands[s]?.connected) };
});
check('emulated headset set to hands only', handSetup.mode === 'hand' && handSetup.handsConnected.every(Boolean), JSON.stringify(handSetup));

await page.click('#vr-slot button');
await page.waitForFunction(() => window.__p15.renderer.xr.isPresenting, null, { timeout: 15000 });
check('immersive VR session starts', true);
await page.waitForTimeout(800);

const connected = await page.evaluate(() => window.__p15.events.filter((e) => e.type === 'input_connected').map((e) => `${e.kind}:${e.hand}`));
check('both tracked hands detected, no controllers', connected.includes('hand:left') && connected.includes('hand:right') && !connected.some((c) => c.startsWith('controller')), connected.join(', '));

// Aiming helper: place the right hand and point its ray at a world position.
const lookAt = (from, to) => {
  const dir = new THREE.Vector3(...to).sub(new THREE.Vector3(...from)).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), dir);
  return { from, q: [q.x, q.y, q.z, q.w] };
};
async function aim(to, side = 'right') {
  const { from, q } = lookAt([side === 'right' ? 0.2 : -0.2, 1.1, -0.2], to);
  await page.evaluate(({ from, q, side }) => {
    const h = window.__device.hands[side];
    h.position.set(...from); h.quaternion.set(...q);
  }, { from, q, side });
  await page.waitForTimeout(250);
}
async function pinch(side = 'right') {
  await page.evaluate((side) => window.__device.hands[side].setPinchValueImmediate(1), side);
  await page.waitForTimeout(350);
  await page.evaluate((side) => window.__device.hands[side].setPinchValueImmediate(0), side);
  await page.waitForTimeout(350);
}
const state = () => page.evaluate(() => ({ selected: window.__p15.model.selected, yaw: window.__p15.model.yaw, rotations: window.__p15.model.rotations, types: window.__p15.events.map((e) => e.type) }));
const count = (s, t) => s.types.filter((x) => x === t).length;

// 1. Pinch at empty space (a wall) must not select.
await aim([-1.5, 1.2, -1.8]);
await pinch();
let s = await state();
check('pinch at empty space does not select the cube', !s.selected && count(s, 'pinch_no_target') >= 1, `selected=${s.selected}`);

// 2. Rotate before any selection is refused.
await aim([0.55, 1.0, -0.95]);
await pinch();
s = await state();
check('Rotate without a selected cube is refused', s.yaw === 0 && count(s, 'rotate_refused') >= 1, `yaw=${s.yaw}`);

// 3. Point and pinch the cube.
await aim([0, 1.0, -1.2]);
await pinch();
s = await state();
check('point and pinch selects the cube', s.selected && count(s, 'cube_selected') === 1);

// 4. Rotate twice: 15, then 30.
await aim([0.55, 1.0, -0.95]);
await pinch();
s = await state();
check('first Rotate activation gives 15 degrees', s.yaw === 15 && s.rotations === 1, `yaw=${s.yaw}`);
await pinch();
s = await state();
check('second Rotate activation gives 30 degrees', s.yaw === 30 && s.rotations === 2, `yaw=${s.yaw}`);
const cubeYawDeg = await page.evaluate(() => Math.round(window.__p15.cube.rotation.y * 180 / Math.PI));
check('the 3D cube is actually turned by 30 degrees', cubeYawDeg === 30, `cube.rotation.y=${cubeYawDeg}`);

// 5. A held pinch counts once; the left hand also works.
await page.evaluate(() => window.__device.hands.right.setPinchValueImmediate(1));
await page.waitForTimeout(1000);
await page.evaluate(() => window.__device.hands.right.setPinchValueImmediate(0));
await page.waitForTimeout(300);
s = await state();
check('a held pinch rotates only once (45, not more)', s.yaw === 45, `yaw=${s.yaw}`);
await aim([0.55, 1.0, -0.95], 'left');
await pinch('left');
s = await state();
check('the left hand can also activate Rotate', s.yaw === 60, `yaw=${s.yaw}`);

// 6. Tracking lost: a hand that is not tracked cannot select.
await page.evaluate(() => { window.__device.hands.right.connected = false; });
await page.waitForTimeout(400);
const afterLoss = await state();
check('hand disconnect is recorded', count(afterLoss, 'input_disconnected') >= 1);

// 7. Event trace reached the server's log file.
await page.waitForTimeout(500);
const logged = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
check('event trace was saved by the local server', logged.some((e) => e.type === 'cube_rotated'), `${logged.length} events`);
check('no browser console errors', consoleErrors.length === 0, consoleErrors.slice(0, 2).join(' | '));

fs.mkdirSync(path.join(root, 'test', 'e2e', 'output'), { recursive: true });
await page.screenshot({ path: path.join(root, 'test', 'e2e', 'output', 'desktop-page.png') });
const version = browser.version();
await browser.close();
server.kill();
if (fs.existsSync(logFile)) fs.copyFileSync(logFile, path.join(root, 'test', 'e2e', 'output', 'emulated-events.jsonl'));
fs.rmSync(tempDir, { recursive: true, force: true }); // only the folder this run created

const failed = results.filter((r) => !r.ok).length;
fs.writeFileSync(path.join(root, 'test', 'e2e', 'output', 'results.json'), JSON.stringify({ when: new Date().toISOString(), emulator: 'iwer 2.9.2 (metaQuest2 preset)', chrome: version, passed: results.length - failed, failed, results }, null, 2));
console.log(`\n${results.length - failed}/${results.length} checks passed (emulated device)`);
process.exit(failed ? 1 : 0);
