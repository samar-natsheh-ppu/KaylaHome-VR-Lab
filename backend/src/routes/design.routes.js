import { Router } from 'express';
import { wrap } from '../http/errors.js';
import { requireRole } from '../http/auth-middleware.js';

// A customer saves, reads, updates and deletes their own designs. The owner is always taken from the token, never from the request.
export function designRoutes(designService) {
  const router = Router();
  router.use(requireRole('Customer'));

  router.get('/', wrap(async (req, res) => {
    res.json(await designService.list(req.user.id));
  }));

  router.post('/', wrap(async (req, res) => {
    const design = await designService.create(req.user.id, req.body);
    res.status(201).location(`/api/designs/${design.designId}`).json(design);
  }));

  router.get('/:id', wrap(async (req, res) => {
    res.json(await designService.get(req.user.id, req.params.id));
  }));

  router.put('/:id', wrap(async (req, res) => {
    res.json(await designService.update(req.user.id, req.params.id, req.body));
  }));

  router.delete('/:id', wrap(async (req, res) => {
    await designService.remove(req.user.id, req.params.id);
    res.status(204).end();
  }));

  return router;
}
