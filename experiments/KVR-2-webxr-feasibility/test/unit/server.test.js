// Regression tests for server.js, added 24 Dec 2026 (after the headset test of 23 Dec).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const headsetLog = path.join(root, 'logs', 'device-events.jsonl');
const snapshot = () => (fs.existsSync(headsetLog) ? fs.readFileSync(headsetLog, 'utf8') : null);

const freePort = () => new Promise((resolve) => {
  const probe = net.createServer().listen(0, '127.0.0.1', () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});

// Starts the real server with its log in a temporary folder; everything is removed after the test.
async function startServer(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kvr2-test-'));
  const logFile = path.join(dir, 'events.jsonl');
  const port = await freePort();
  const child = spawn(process.execPath, ['server.js'], {
    cwd: root, stdio: ['ignore', 'pipe', 'ignore'],
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', P15_TOKEN: 'testtoken', P15_LOG_FILE: logFile },
  });
  t.after(() => { child.kill(); fs.rmSync(dir, { recursive: true, force: true }); });
  await new Promise((resolve, reject) => {
    child.stdout.once('data', resolve);
    child.once('exit', (code) => reject(new Error(`server exited (${code})`)));
  });
  // http.request sends the path exactly as written (fetch would normalise it first).
  const send = (urlPath, { method = 'GET', body } = {}) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: urlPath, method }, (res) => { res.resume(); resolve(res.statusCode); });
    req.on('error', reject);
    req.end(body);
  });
  return { send, logFile };
}

test('a malformed request address gets 400 and the server keeps running', async (t) => {
  const { send } = await startServer(t);
  for (const bad of ['/%', '/%E0%A4%A', '/vendor/three/%ZZ', '//[']) {
    assert.equal(await send(bad), 400, bad);
    assert.equal(await send('/health'), 200, `server alive after ${bad}`);
  }
});

test('P15_LOG_FILE keeps test events out of the headset log', async (t) => {
  const before = snapshot();
  const { send, logFile } = await startServer(t);
  const status = await send('/log?t=testtoken', { method: 'POST', body: JSON.stringify({ type: 'unit_test_event' }) });
  assert.equal(status, 204);
  assert.match(fs.readFileSync(logFile, 'utf8'), /unit_test_event/);
  assert.equal(snapshot(), before);
});

test('the automated browser tests never name the headset log and always redirect it', () => {
  for (const name of ['run.mjs', 'tunnel-check.mjs']) {
    const source = fs.readFileSync(path.join(root, 'test', 'e2e', name), 'utf8');
    assert.doesNotMatch(source, /device-events\.jsonl|['"]logs['"]/, name);
    assert.match(source, /P15_LOG_FILE/, name);
  }
});
