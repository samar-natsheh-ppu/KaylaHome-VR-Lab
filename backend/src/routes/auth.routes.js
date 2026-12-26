import { Router } from 'express';
import { wrap } from '../http/errors.js';

export function authRoutes(authService) {
  const router = Router();

  router.post('/register', wrap(async (req, res) => {
    res.status(201).json(await authService.register(req.body));
  }));

  return router;
}
