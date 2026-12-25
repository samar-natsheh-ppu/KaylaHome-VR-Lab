import test from 'node:test';
import assert from 'node:assert/strict';
import { checkTestDatabaseUrl, assertSafeToReset } from './safe-test-db.js';

const DEV = 'postgres://u:p@127.0.0.1:5432/kaylahome_lab_dev';

test('accepts a local database whose name ends with _test', () => {
  assert.equal(checkTestDatabaseUrl('postgres://u:p@127.0.0.1:5432/kaylahome_lab_test', DEV), 'kaylahome_lab_test');
  assert.equal(checkTestDatabaseUrl('postgres://u@localhost:5433/x_test'), 'x_test');
});

test('refuses development, default and unnamed databases', () => {
  for (const name of ['kaylahome_lab_dev', 'postgres', 'kaylahome_lab', 'testing', '']) {
    assert.throws(() => checkTestDatabaseUrl(`postgres://u:p@127.0.0.1:5432/${name}`, DEV), /refusing/, name);
  }
});

test('refuses a remote host even if the name ends with _test', () => {
  assert.throws(() => checkTestDatabaseUrl('postgres://u:p@db.example.com:5432/app_test'), /not this computer/);
});

test('refuses when the test URL is the same database as DATABASE_URL', () => {
  const same = 'postgres://u:p@127.0.0.1:5432/app_test';
  assert.throws(() => checkTestDatabaseUrl(same, same), /same database/);
});

test('refuses a missing or invalid URL', () => {
  assert.throws(() => checkTestDatabaseUrl(undefined), /not set/);
  assert.throws(() => checkTestDatabaseUrl('not a url'), /not a valid URL/);
});

test('treats every spelling of this computer and the default port as the same database', () => {
  const dev = 'postgres://u:p@127.0.0.1:5432/app_test';
  for (const alias of ['postgres://u:p@localhost:5432/app_test', 'postgres://u:p@127.0.0.1/app_test',
    'postgres://u:p@[::1]:5432/app_test', 'postgres://u:p@LOCALHOST/app_test', 'postgres://u:p@127.0.0.2:5432/app_test']) {
    assert.throws(() => checkTestDatabaseUrl(alias, dev), /same database/, alias);
  }
});

test('refuses URL parameters, which could point the connection somewhere else', () => {
  assert.throws(() => checkTestDatabaseUrl('postgres://u:p@127.0.0.1:5432/x_test?host=db.example.com'), /must not have parameters/);
});

// A fake pool, so the live-connection checks can be tested without a database.
const fakePool = (db, tables, started = 'boot-1') => ({
  query: async (sql) => (sql.includes('current_database')
    ? { rows: [{ db, started }] }
    : { rows: tables.map((table_name) => ({ table_name })) }),
});

test('live check: refuses when DATABASE_URL reaches the same server and database under another name', async () => {
  const identifyUrl = async () => ({ db: 'x_test', started: 'boot-1' });
  await assert.rejects(assertSafeToReset(fakePool('x_test', []), 'x_test', { developmentUrl: 'postgres://u@alias/x_test', identifyUrl }),
    /reaches this same database/);
  // another server, or one that cannot be reached, is a different database
  await assertSafeToReset(fakePool('x_test', []), 'x_test', { developmentUrl: 'postgres://u@a/x_test', identifyUrl: async () => ({ db: 'x_test', started: 'boot-2' }) });
  await assertSafeToReset(fakePool('x_test', []), 'x_test', { developmentUrl: 'postgres://u@a/x_test', identifyUrl: async () => null });
});

test('live check: refuses if the connected database is not the expected one', async () => {
  await assert.rejects(assertSafeToReset(fakePool('kaylahome_lab_dev', []), 'kaylahome_lab_test'), /connected to "kaylahome_lab_dev"/);
});

test('live check: refuses a database that holds tables which are not ours', async () => {
  await assert.rejects(assertSafeToReset(fakePool('x_test', ['users', 'orders', 'payments']), 'x_test'), /not ours \(orders, payments\)/);
});

test('live check: allows an empty database and one that only holds our tables', async () => {
  await assertSafeToReset(fakePool('x_test', []), 'x_test');
  await assertSafeToReset(fakePool('x_test', ['users', 'furniture', 'designs', 'design_items', 'schema_migrations']), 'x_test');
});
