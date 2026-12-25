import express from 'express';

// The Express application, built from a database so tests can use a test database.
export function createApp(db) {
  const app = express();
  app.use(express.json());

  // Health check: 200 only if the database answers.
  app.get('/api/health', async (_req, res) => {
    try {
      await db.sequelize.authenticate();
      res.json({ status: 'ok', database: 'up' });
    } catch {
      res.status(503).json({ status: 'error', database: 'down' });
    }
  });

  app.use((_req, res) => res.status(404).json({ error: 'not found' }));
  return app;
}
