import { HttpError } from './errors.js';
import { verifyToken } from '../security/jwt.js';

// 401 = we do not know who you are. 403 = we know, but your role may not do this.
export function requireAuth(config) {
  return (req, _res, next) => {
    const match = /^Bearer (.+)$/.exec(req.headers.authorization ?? '');
    const data = match ? verifyToken(match[1], config.jwtSecret) : null;
    if (!data) return next(new HttpError(401, 'sign in required'));
    req.user = { id: data.sub, role: data.role };
    return next();
  };
}

export const requireRole = (role) => (req, _res, next) =>
  (req.user?.role === role ? next() : next(new HttpError(403, 'your role does not allow this')));
