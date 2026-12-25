import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabase } from './db.js';
import { migrate } from './migrate.js';
import { createApp } from './app.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const db = createDatabase();
// The SQL scripts are in ../../database, both on your computer and inside the container.
const dir = path.join(here, '..', '..', 'database');

const applied = await migrate(db.sequelize, dir);
console.log(applied.length ? `applied: ${applied.join(', ')}` : 'database already up to date');
const port = Number(process.env.PORT || 3000);
createApp(db).listen(port, () => console.log(`API listening on ${port}`));
