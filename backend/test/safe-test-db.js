// Protection for the integration tests, which wipe their database before running.
// They refuse to run unless the target is clearly a disposable test database on this computer.
import pg from 'pg';

const KNOWN_TABLES = ['design_items', 'designs', 'furniture', 'users', 'schema_migrations'];
// Every one of these names means "this computer".
const isLoopback = (host) => /^(localhost|127(\.\d{1,3}){3}|\[::1\]|::1)$/.test(host);

// The parts that identify a database, with equal spellings made equal.
function target(text) {
  const url = new URL(text);
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  return {
    params: [...url.searchParams.keys()],
    host: isLoopback(host) ? 'loopback' : host,
    port: url.port || '5432',
    name: decodeURIComponent(url.pathname.replace(/^\//, '')),
  };
}

// Checks the URL text (no connection needed). Returns the database name, or throws.
export function checkTestDatabaseUrl(testUrl, developmentUrl) {
  if (!testUrl) throw new Error('TEST_DATABASE_URL is not set');
  let test;
  try { test = target(testUrl); } catch { throw new Error('TEST_DATABASE_URL is not a valid URL'); }
  if (!/^[a-z0-9_]*_test$/.test(test.name)) {
    throw new Error(`refusing to run: database name "${test.name}" must end with "_test"`);
  }
  if (test.host !== 'loopback') throw new Error(`refusing to run: host "${test.host}" is not this computer`);
  // "?host=..." and similar would override the parts that were just checked.
  if (test.params.length) throw new Error(`refusing to run: TEST_DATABASE_URL must not have parameters (${test.params.join(', ')})`);
  if (developmentUrl) {
    let dev = null;
    try { dev = target(developmentUrl); } catch { /* not a URL: nothing to compare */ }
    if (dev && dev.host === test.host && dev.port === test.port && dev.name === test.name) {
      throw new Error('refusing to run: TEST_DATABASE_URL points at the same database as DATABASE_URL');
    }
  }
  return test.name;
}

// Which server and database a connection really reaches. The same pair means the same database,
// however the two URLs are written.
const IDENTITY = 'SELECT current_database() AS db, pg_postmaster_start_time()::text AS started';

async function identify(url) {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 3000 });
  try {
    await client.connect();
    return (await client.query(IDENTITY)).rows[0];
  } catch {
    return null; // cannot connect, so it is not the database we are connected to
  } finally {
    await client.end().catch(() => {});
  }
}

// Checks the live connection before anything is deleted: it is the expected test database, it is not the
// development database, and it holds nothing except this project's own tables.
export async function assertSafeToReset(pool, expectedName, { developmentUrl, identifyUrl = identify } = {}) {
  const { rows: [here] } = await pool.query(IDENTITY);
  if (here.db !== expectedName) throw new Error(`refusing to reset: connected to "${here.db}", expected "${expectedName}"`);
  if (developmentUrl) {
    const dev = await identifyUrl(developmentUrl);
    if (dev && dev.db === here.db && dev.started === here.started) {
      throw new Error('refusing to reset: DATABASE_URL reaches this same database');
    }
  }
  const { rows } = await pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'");
  const foreign = rows.map((r) => r.table_name).filter((t) => !KNOWN_TABLES.includes(t));
  if (foreign.length) throw new Error(`refusing to reset "${here.db}": it contains tables that are not ours (${foreign.join(', ')})`);
}

// Drops only this project's tables, never the whole schema.
export async function resetProjectTables(pool) {
  await pool.query(`DROP TABLE IF EXISTS ${KNOWN_TABLES.join(', ')} CASCADE`);
}
