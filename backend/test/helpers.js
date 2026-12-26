// Shared set-up for the API tests: a clean test database and the app listening on a free port.
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { createDatabase } from '../src/db.js';
import { migrate } from '../src/migrate.js';
import { createApp } from '../src/app.js';
import { createAuthService } from '../src/services/auth.service.js';
import { createUserRepository } from '../src/repositories/user.repository.js';
import { checkTestDatabaseUrl, assertSafeToReset, resetProjectTables } from './safe-test-db.js';

const migrations = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'database');

// A random secret for each test run; no real secret is written anywhere.
export const testConfig = () => ({ jwtSecret: randomBytes(32).toString('hex'), tokenTtlSeconds: 1800, admin: null });

export async function startTestApp(config = testConfig()) {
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

  // Registers (unless it exists) and signs in; returns the token.
  async function signIn(email, password = 'long enough 12') {
    await request('POST', '/api/auth/register', { body: { email, password } });
    return (await request('POST', '/api/auth/login', { body: { email, password } })).body.accessToken;
  }

  async function signInAdmin(email = 'admin@example.test', password = 'admin long enough') {
    await createAuthService(createUserRepository(db), config).ensureAdmin({ email, password });
    return (await request('POST', '/api/auth/login', { body: { email, password } })).body.accessToken;
  }

  // Puts one piece of furniture into a saved design directly in the database (used before the designs API exists).
  async function useInDesign(furnitureId) {
    const email = `owner-${randomBytes(4).toString('hex')}@example.test`;
    await signIn(email);
    const { rows } = await pool.query(
      `INSERT INTO designs (user_id, name) SELECT user_id, 'uses it' FROM users WHERE email = $1 RETURNING design_id`, [email]);
    await pool.query('INSERT INTO design_items (design_id, furniture_id, pos_x, pos_z, yaw_deg) VALUES ($1, $2, 0, 0, 0)',
      [rows[0].design_id, furnitureId]);
    return rows[0].design_id;
  }

  return {
    db,
    pool,
    useInDesign,
    base,
    config,
    request,
    signIn,
    signInAdmin,
    async stop() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await db.close();
      await pool.end();
    },
  };
}
