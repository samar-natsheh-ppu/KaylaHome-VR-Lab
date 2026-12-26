import { Router } from 'express';
import { wrap } from '../http/errors.js';
import { requireRole } from '../http/auth-middleware.js';

// A customer reads their own designs. The owner is always taken from the token, never from the request.
export function designRoutes(designService) {
  const router = Router();
  router.use(requireRole('Customer'));

  router.get('/', wrap(async (req, res) => {
    res.json(await designService.list(req.user.id));
  }));

  router.get('/:id', wrap(async (req, res) => {
    res.json(await designService.get(req.user.id, req.params.id));
  }));

  return router;
}
