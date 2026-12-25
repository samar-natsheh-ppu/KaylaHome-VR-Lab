import fs from 'node:fs';
import path from 'node:path';

// Applies database/*.sql in file-name order, once each. Applied files are recorded in schema_migrations,
// and each file runs in its own transaction, so a failing file leaves nothing half-done.
export async function migrate(sequelize, dir) {
  await sequelize.query('CREATE TABLE IF NOT EXISTS schema_migrations (file TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  const applied = [];
  for (const file of files) {
    const [rows] = await sequelize.query('SELECT 1 FROM schema_migrations WHERE file = :file', { replacements: { file } });
    if (rows.length) continue;
    try {
      await sequelize.transaction(async (transaction) => {
        await sequelize.query(fs.readFileSync(path.join(dir, file), 'utf8'), { transaction });
        await sequelize.query('INSERT INTO schema_migrations (file) VALUES (:file)', { replacements: { file }, transaction });
      });
      applied.push(file);
    } catch (err) {
      throw new Error(`migration ${file} failed: ${err.message}`);
    }
  }
  return applied;
}
