// Shared set-up for the API tests: a clean test database and the app listening on a free port.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { createDatabase } from '../src/db.js';
import { migrate } from '../src/migrate.js';
import { createApp } from '../src/app.js';
import { checkTestDatabaseUrl, assertSafeToReset, resetProjectTables } from './safe-test-db.js';

const migrations = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'database');

export async function startTestApp(config) {
  const name = checkTestDatabaseUrl(process.env.TEST_DATABASE_URL, process.env.DATABASE_URL);
  const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL }); // plain SQL for the test's own checks
  await assertSafeToReset(pool, name, { developmentUrl: process.env.DATABASE_URL }); // only our own test database
  await resetProjectTables(pool);
  const db = createDatabase(process.env.TEST_DATABASE_URL); // the ORM, as the application uses it
  await migrate(db.sequelize, migrations);
  const server = createApp(db, config).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  // Sends a request; returns { status, body }.
  async function request(method, url, { body, token, raw, headers = {} } = {}) {
    const res = await fetch(base + url, {
      method,
      headers: {
        ...(body !== undefined || raw !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
    });
    const text = await res.text();
    let parsed = text;
    try { parsed = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, body: parsed };
  }

  return {
    db,
    pool,
    base,
    request,
    async stop() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await db.close();
      await pool.end();
    },
  };
}
