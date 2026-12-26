import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { createDatabase } from '../src/db.js';
import { migrate } from '../src/migrate.js';
import { createApp } from '../src/app.js';
import { checkTestDatabaseUrl, assertSafeToReset, resetProjectTables } from './safe-test-db.js';

// Integration tests: they need a real PostgreSQL, given in TEST_DATABASE_URL. They delete this project's tables
// first, so safe-test-db.js refuses to run unless the target is a local database whose name ends with _test.
const url = process.env.TEST_DATABASE_URL;
const testDbName = checkTestDatabaseUrl(url, process.env.DATABASE_URL);
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'database');
const pool = new pg.Pool({ connectionString: url }); // plain SQL to check what the database really holds
const db = createDatabase(url); // the ORM, as the application uses it

before(async () => {
  await assertSafeToReset(pool, testDbName, { developmentUrl: process.env.DATABASE_URL }); // checks the live connection before anything is deleted
  await resetProjectTables(pool);
  await migrate(db.sequelize, dir);
});
after(async () => { await db.close(); await pool.end(); });

const rejects = async (sql, params, code) => {
  await assert.rejects(pool.query(sql, params), (e) => e.code === code, `expected SQLSTATE ${code} for: ${sql}`);
};
const UNIQUE = '23505', FK = '23503', RESTRICT = '23001', CHECK = '23514';

async function user(email = 'a@example.test') {
  return (await pool.query("INSERT INTO users (email, password_hash) VALUES ($1, 'x') RETURNING user_id", [email])).rows[0].user_id;
}
async function furnitureId(key = 'sofa_01') {
  return (await pool.query('SELECT furniture_id FROM furniture WHERE model_key = $1', [key])).rows[0].furniture_id;
}

test('migration creates exactly the four tables', async () => {
  const { rows } = await pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name <> 'schema_migrations' ORDER BY 1");
  assert.deepEqual(rows.map((r) => r.table_name), ['design_items', 'designs', 'furniture', 'users']);
});

test('all three migrations were applied once, in order', async () => {
  const { rows } = await pool.query('SELECT file FROM schema_migrations ORDER BY file');
  assert.deepEqual(rows.map((r) => r.file), ['001_schema.sql', '002_seed_furniture.sql', '003_allow_shared_model_key.sql']);
});

test('running the migration again changes nothing', async () => {
  assert.deepEqual(await migrate(db.sequelize, dir), []);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM furniture')).rows[0].n, 5);
});

test('seed holds the five approved models with their sizes', async () => {
  const { rows } = await pool.query('SELECT model_key, width_m::float AS w, depth_m::float AS d, height_m::float AS h FROM furniture ORDER BY model_key');
  assert.deepEqual(rows, [
    { model_key: 'armchair_01', w: 0.85, d: 0.85, h: 0.9 },
    { model_key: 'coffee_table_01', w: 1.1, d: 0.6, h: 0.45 },
    { model_key: 'floor_lamp_01', w: 0.35, d: 0.35, h: 1.6 },
    { model_key: 'sofa_01', w: 2, d: 0.9, h: 0.85 },
    { model_key: 'tv_unit_01', w: 1.6, d: 0.4, h: 0.5 },
  ]);
});

test('users: unique email, role limited to Customer or Administrator, role defaults to Customer', async () => {
  await user('dup@example.test');
  await rejects("INSERT INTO users (email, password_hash) VALUES ('dup@example.test', 'x')", [], UNIQUE);
  await rejects("INSERT INTO users (email, password_hash, role) VALUES ('r@example.test', 'x', 'Root')", [], CHECK);
  const { rows } = await pool.query("SELECT role FROM users WHERE email = 'dup@example.test'");
  assert.equal(rows[0].role, 'Customer');
});

test('furniture: sizes must be positive and furniture_id stays unique', async () => {
  await rejects("INSERT INTO furniture (name, category, model_key, width_m, depth_m, height_m) VALUES ('b','c','bad_1',0,1,1)", [], CHECK);
  const id = await furnitureId('sofa_01');
  await rejects("INSERT INTO furniture (furniture_id, name, category, model_key, width_m, depth_m, height_m) VALUES ($1,'copy','c','sofa_01',1,1,1)", [id], UNIQUE);
});

test('NFR-03: a catalog of 10 entries is possible; several entries may share one approved model', async () => {
  // The seed has the 5 approved entries. Add 5 more entries that reuse the same approved models (test data only).
  const base = (await pool.query('SELECT name, category, model_key, width_m, depth_m, height_m FROM furniture ORDER BY model_key')).rows;
  assert.equal(base.length, 5);
  for (const f of base) {
    await pool.query(
      'INSERT INTO furniture (name, category, model_key, width_m, depth_m, height_m) VALUES ($1, $2, $3, $4, $5, $6)',
      [`${f.name} (second entry)`, f.category, f.model_key, f.width_m, f.depth_m, f.height_m]);
  }
  const { rows } = await pool.query('SELECT count(*)::int AS n, count(DISTINCT furniture_id)::int AS ids, count(DISTINCT model_key)::int AS models FROM furniture');
  assert.deepEqual(rows[0], { n: 10, ids: 10, models: 5 }); // 10 entries, 10 different ids, still only 5 approved models
  // A design can use two different entries of the same model.
  const ids = (await pool.query("SELECT furniture_id FROM furniture WHERE model_key = 'sofa_01'")).rows.map((r) => r.furniture_id);
  assert.equal(ids.length, 2);
  const d = (await pool.query('INSERT INTO designs (user_id, name) VALUES ($1, $2) RETURNING design_id', [await user('nfr03@example.test'), 'ten'])).rows[0].design_id;
  for (const fid of ids) await pool.query('INSERT INTO design_items (design_id, furniture_id, pos_x, pos_z, yaw_deg) VALUES ($1, $2, 0, 0, 0)', [d, fid]);
  // remove the extra test entries again (they are not in use) so later tests see the 5 seeded ones
  await pool.query("DELETE FROM design_items WHERE design_id = $1", [d]);
  await pool.query("DELETE FROM furniture WHERE name LIKE '% (second entry)'");
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM furniture')).rows[0].n, 5);
});

test('design_items: yaw must be 0-345 in steps of 15', async () => {
  const d = (await pool.query('INSERT INTO designs (user_id, name) VALUES ($1, $2) RETURNING design_id', [await user('y@example.test'), 'yaw'])).rows[0].design_id;
  const f = await furnitureId();
  const insert = 'INSERT INTO design_items (design_id, furniture_id, pos_x, pos_z, yaw_deg) VALUES ($1, $2, 0, 0, $3)';
  for (const ok of [0, 15, 90, 345]) await pool.query(insert, [d, f, ok]);
  for (const bad of [-15, 7, 350, 360]) await rejects(insert, [d, f, bad], CHECK);
});

test('foreign keys: unknown design or furniture is rejected', async () => {
  const u = await user('fk@example.test');
  await rejects('INSERT INTO designs (user_id, name) VALUES ($1, $2)', ['00000000-0000-0000-0000-000000000000', 'x'], FK);
  const d = (await pool.query('INSERT INTO designs (user_id, name) VALUES ($1, $2) RETURNING design_id', [u, 'fk'])).rows[0].design_id;
  await rejects('INSERT INTO design_items (design_id, furniture_id, pos_x, pos_z, yaw_deg) VALUES ($1, $2, 0, 0, 0)', [d, '00000000-0000-0000-0000-000000000000'], FK);
});

test('deleting a design deletes its items; deleting furniture that is in use is refused', async () => {
  const u = await user('del@example.test');
  const d = (await pool.query('INSERT INTO designs (user_id, name) VALUES ($1, $2) RETURNING design_id', [u, 'del'])).rows[0].design_id;
  const f = await furnitureId('armchair_01');
  await pool.query('INSERT INTO design_items (design_id, furniture_id, pos_x, pos_z, yaw_deg) VALUES ($1, $2, 1, 1, 0), ($1, $2, -1, 1, 90)', [d, f]);
  await rejects('DELETE FROM furniture WHERE furniture_id = $1', [f], RESTRICT);
  await pool.query('DELETE FROM designs WHERE design_id = $1', [d]);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM design_items WHERE design_id = $1', [d])).rows[0].n, 0);
  await pool.query('DELETE FROM furniture WHERE furniture_id = $1', [f]); // now unused, so allowed
});

test('the ORM models match the tables: every model column exists and can be read', async () => {
  for (const model of Object.values(db.models)) {
    const columns = (await pool.query('SELECT column_name FROM information_schema.columns WHERE table_name = $1', [model.tableName]))
      .rows.map((r) => r.column_name).sort();
    const mapped = Object.values(model.getAttributes()).map((a) => a.field).sort();
    assert.deepEqual(mapped, columns, model.tableName);
    await model.findAll({ limit: 1 });
  }
});

test('GET /api/health is 200 with the database up and 503 with it down', async () => {
  const config = { jwtSecret: 'x'.repeat(32), tokenTtlSeconds: 60 }; // test value only
  const up = createApp(db, config);
  const server = up.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const ok = await fetch(`${base}/api/health`);
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { status: 'ok', database: 'up' });
    assert.equal((await fetch(`${base}/nope`)).status, 404);
  } finally { server.close(); }

  const down = { sequelize: { authenticate: async () => { throw new Error('down'); } }, models: {} };
  const broken = createApp(down, config).listen(0);
  try {
    const res = await fetch(`http://127.0.0.1:${broken.address().port}/api/health`);
    assert.equal(res.status, 503);
  } finally { broken.close(); }
});
