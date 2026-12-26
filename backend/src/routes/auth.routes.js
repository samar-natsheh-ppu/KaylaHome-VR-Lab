import { Router } from 'express';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { wrap } from '../http/errors.js';

// A simple brake on guessing passwords and on mass registration: after too many tries, 429 for a while.
export function authRoutes(authService, { loginLimit = 10, loginIpLimit = 50, registerLimit = 100, windowMs = 15 * 60 * 1000 } = {}) {
  const router = Router();
  const options = { windowMs, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'too many attempts, try again later' } };
  // Only failed sign-ins count, per address and email, so one mistyping user does not block the others.
  const loginBrake = rateLimit({
    ...options,
    limit: loginLimit,
    skipSuccessfulRequests: true,
    keyGenerator: (req) => `${ipKeyGenerator(req.ip)}|${String(req.body?.email ?? '').trim().toLowerCase().slice(0, 254)}`,
  });
  // Failed sign-ins per address over all emails: one password cannot be tried against many accounts.
  const addressBrake = rateLimit({ ...options, limit: loginIpLimit, skipSuccessfulRequests: true });
  const registerBrake = rateLimit({ ...options, limit: registerLimit });

  router.post('/register', registerBrake, wrap(async (req, res) => {
    res.status(201).json(await authService.register(req.body));
  }));

  router.post('/login', addressBrake,
    loginBrake, wrap(async (req, res) => {
    res.json(await authService.login(req.body));
  }));

  return router;
}
