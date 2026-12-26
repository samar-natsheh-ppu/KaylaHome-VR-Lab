import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from './helpers.js';

let app;
before(async () => { app = await startTestApp(); });
after(() => app.stop());

test('the server serves the administrator page and its scripts', async () => {
  const page = await app.request('GET', '/admin.html');
  assert.equal(page.status, 200);
  assert.match(page.body, /Catalog administration/);
  for (const url of ['/admin.js', '/admin-ui.js', '/catalog-ui.js', '/styles.css']) {
    assert.equal((await app.request('GET', url)).status, 200, url);
  }
});
