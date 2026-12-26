import { Router } from 'express';
import { wrap } from '../http/errors.js';
import { requireRole } from '../http/auth-middleware.js';

// Every catalog route needs a signed-in user; only an administrator may write (BR-02).
export function furnitureRoutes(furnitureService) {
  const router = Router();
  const adminOnly = requireRole('Administrator');

  router.get('/', wrap(async (_req, res) => {
    res.json(await furnitureService.list());
  }));

  router.post('/', adminOnly, wrap(async (req, res) => {
    const entry = await furnitureService.create(req.body);
    res.status(201).location(`${req.baseUrl}/${entry.furnitureId}`).json(entry);
  }));

  router.put('/:id', adminOnly, wrap(async (req, res) => {
    res.json(await furnitureService.update(req.params.id, req.body));
  }));

  router.delete('/:id', adminOnly, wrap(async (req, res) => {
    await furnitureService.remove(req.params.id);
    res.status(204).end();
  }));

  return router;
}
