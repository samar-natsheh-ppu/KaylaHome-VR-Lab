// Checks on the project itself: the layers stay apart (NFR-07) and no secret is committed (NFR-01).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (file) => fs.readFileSync(root + file, 'utf8');
const imports = (file) => [...read(file).matchAll(/^import [^'"]*['"]([^'"]+)['"]/gm)].map((m) => m[1]);
const filesIn = (dir) => fs.readdirSync(root + dir).filter((f) => f.endsWith('.js')).map((f) => `${dir}/${f}`);

test('NT-07: routes do not use the database, services do not use HTTP libraries or the database, repositories do not use HTTP', () => {
  const forbidden = {
    'backend/src/routes': /^(pg|sequelize)$|repositories|models\.js|db\.js/,
    'backend/src/services': /^(express|pg|sequelize)|routes|repositories|models\.js|db\.js/,
    'backend/src/repositories': /^express|routes|services|errors\.js/,
  };
  for (const [dir, pattern] of Object.entries(forbidden)) {
    const files = filesIn(dir);
    assert.ok(files.length, dir);
    for (const file of files) assert.deepEqual(imports(file).filter((name) => pattern.test(name)), [], file);
  }
});

let tracked = null;
try {
  tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
} catch { /* not a git checkout (for example inside the container) */ }

test('NT-01: no .env file, private key, access key or token is tracked by Git', { skip: !tracked && 'not a Git checkout' }, () => {
  assert.deepEqual(tracked.filter((f) => /(^|\/)\.env($|\.)/.test(f) && !f.endsWith('.env.example')), []);
  const secret = /-----BEGIN [A-Z ]*PRIVATE KEY-----|\bAKIA[0-9A-Z]{16}\b|\bgh[pousr]_[A-Za-z0-9]{30,}|\bsk-[A-Za-z0-9_-]{30,}|\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|JWT_SECRET=[0-9a-f]{32,}/;
  const found = tracked.filter((f) => !/\.(png|jpg|glb|ico|zip)$/.test(f) && fs.existsSync(root + f) && secret.test(read(f)));
  assert.deepEqual(found, []);
});
