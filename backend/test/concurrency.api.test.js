// Requests and start-up steps that happen at the same moment, or fail half-way (BR-01, BR-06).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { migrate } from '../src/migrate.js';
import { startTestApp } from './helpers.js';

let app;
let admin;
before(async () => {
  app = await startTestApp();
  admin = await app.signInAdmin();
});
after(() => app.stop());

test('TC-01: the same address registered many times at once gives one account', async () => {
  const results = await Promise.all(Array.from({ length: 8 }, (_, i) => app.request('POST', '/api/auth/register', {
    body: { email: i % 2 ? 'Twin@Example.test' : 'twin@example.test', password: 'long enough 12' } })));
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409, 409, 409, 409, 409, 409, 409]);
  const { rows } = await app.pool.query("SELECT count(*)::int AS n FROM users WHERE email = 'twin@example.test'");
  assert.equal(rows[0].n, 1);
});

test('TC-06: two deletes of one entry at once: one deletes it, the other is told it is gone', async () => {
  const added = await app.request('POST', '/api/furniture', { token: admin, body: { name: 'Once', category: 'Seating', modelKey: 'armchair_01' } });
  const remove = () => app.request('DELETE', `/api/furniture/${added.body.furnitureId}`, { token: admin });
  const results = await Promise.all([remove(), remove()]);
  assert.deepEqual(results.map((r) => r.status).sort(), [204, 404]);
});

test('a database script that fails half-way leaves nothing behind and is not recorded', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kvr-migration-'));
  fs.writeFileSync(path.join(dir, '900_broken.sql'),
    'CREATE TABLE half_done (id INT);\nINSERT INTO half_done VALUES (1);\nSELECT * FROM no_such_table;\n');
  try {
    await assert.rejects(migrate(app.db.sequelize, dir), /900_broken\.sql failed/);
    const { rows } = await app.pool.query(
      "SELECT to_regclass('public.half_done') AS t, (SELECT count(*)::int FROM schema_migrations WHERE file = '900_broken.sql') AS n");
    assert.deepEqual(rows[0], { t: null, n: 0 });
  } finally {
    await app.pool.query('DROP TABLE IF EXISTS half_done');
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
