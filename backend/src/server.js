import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabase } from './db.js';
import { migrate } from './migrate.js';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createAuthService } from './services/auth.service.js';
import { createUserRepository } from './repositories/user.repository.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const config = loadConfig(); // stops early if JWT_SECRET is missing or still the example value
const db = createDatabase();
// The SQL scripts are in ../../database, both on your computer and inside the container.
const dir = path.join(here, '..', '..', 'database');

const applied = await migrate(db.sequelize, dir);
console.log(applied.length ? `applied: ${applied.join(', ')}` : 'database already up to date');
if (await createAuthService(createUserRepository(db), config).ensureAdmin(config.admin)) console.log('administrator account created');
const port = Number(process.env.PORT || 3000);
createApp(db, config).listen(port, () => console.log(`API listening on ${port}`));
