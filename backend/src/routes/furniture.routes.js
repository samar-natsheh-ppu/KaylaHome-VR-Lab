import { Router } from 'express';
import { wrap } from '../http/errors.js';

// Every catalog route needs a signed-in user.
export function furnitureRoutes(furnitureService) {
  const router = Router();

  router.get('/', wrap(async (_req, res) => {
    res.json(await furnitureService.list());
  }));

  return router;
}
