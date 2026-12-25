import { Sequelize } from 'sequelize';
import { defineModels } from './models.js';

// ORM: Sequelize. One instance (and connection pool) per process. The URL comes from the environment,
// never from the code. SQL logging is off so that no value (for example a password hash) reaches the logs.
export function createDatabase(url = process.env.DATABASE_URL) {
  if (!url) throw new Error('DATABASE_URL is not set');
  const sequelize = new Sequelize(url, { dialect: 'postgres', logging: false });
  return { sequelize, models: defineModels(sequelize), close: () => sequelize.close() };
}
