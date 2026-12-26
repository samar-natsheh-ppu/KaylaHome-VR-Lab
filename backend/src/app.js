import express from 'express';
import { errorHandler, notFound } from './http/errors.js';
import { staticFiles } from './http/static.js';
import { createUserRepository } from './repositories/user.repository.js';
import { createAuthService } from './services/auth.service.js';
import { authRoutes } from './routes/auth.routes.js';
import { requireAuth } from './http/auth-middleware.js';
import { createFurnitureRepository } from './repositories/furniture.repository.js';
import { createFurnitureService } from './services/furniture.service.js';
import { furnitureRoutes } from './routes/furniture.routes.js';
import { approvedModels } from './approved-models.js';
import { createDesignRepository } from './repositories/design.repository.js';
import { createDesignService } from './services/design.service.js';
import { designRoutes } from './routes/design.routes.js';

// The Express application, built from a database so tests can use a test database.
// This is the only place where repositories, services and routes are connected.
export function createApp(db, config) {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', config.trustProxy);
  app.use(express.json({ limit: '100kb' }));

  // Health check: 200 only if the database answers.
  app.get('/api/health', async (_req, res) => {
    try {
      await db.sequelize.authenticate();
      res.json({ status: 'ok', database: 'up' });
    } catch {
      res.status(503).json({ status: 'error', database: 'down' });
    }
  });

  const users = createUserRepository(db);
  app.use('/api/auth', authRoutes(createAuthService(users, config), config.authLimits));

  const furnitureService = createFurnitureService(createFurnitureRepository(db), approvedModels);
  app.use('/api/furniture', requireAuth(config), furnitureRoutes(furnitureService));

  const designService = createDesignService(createDesignRepository(db), approvedModels);
  app.use('/api/designs', requireAuth(config), designRoutes(designService));

  app.use('/api', notFound);
  app.use(staticFiles());
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
