import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createServer } from '../server.js';

let server;
let port;
before(async () => {
  server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
});
after(() => new Promise((resolve) => server.close(resolve)));

// Raw request, so the path is sent exactly as written (fetch() may rewrite it).
function get(rawPath) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: rawPath }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    }).on('error', reject);
  });
}

test('regression: a malformed %-escape returns 400 and does not stop the server', async () => {
  const bad = await get('/%E0%A4%A');
  assert.equal(bad.status, 400);
  // The server must still answer afterwards (before the fix it crashed with URIError).
  const ok = await get('/');
  assert.equal(ok.status, 200);
  assert.match(ok.body, /Kayla Home VR Lab/);
});

test('other malformed paths also return 400', async () => {
  for (const p of ['/%', '/%zz', '/vendor/three/%E0%A4%A', '/shared/%00']) {
    assert.equal((await get(p)).status, 400, p);
  }
  assert.equal((await get('/')).status, 200);
});

test('a path that tries to leave the served folders is not served', async () => {
  for (const p of ['/../server.js', '/%2e%2e/server.js', '/shared/../../package.json', '/vendor/three/../../package.json']) {
    assert.equal((await get(p)).status, 404, p);
  }
});

test('serves the page, the module files and the model list; unknown files are 404', async () => {
  for (const p of ['/', '/main.js', '/room.js', '/models.js', '/layout.js', '/shared/approved-models.json', '/shared/geometry.js']) {
    assert.equal((await get(p)).status, 200, p);
  }
  assert.equal((await get('/nope.js')).status, 404);
});
