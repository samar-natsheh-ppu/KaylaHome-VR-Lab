import { HttpError } from '../http/errors.js';
import { hashPassword, verifyPassword } from '../security/password.js';
import { createToken } from '../security/jwt.js';
import { normalizeEmail, requirePassword, PASSWORD_MAX } from '../validation.js';

// Business rules for accounts (BR-01). The repository is passed in, so tests can use a fake one.
export function createAuthService(users, config) {
  // Used when the email does not exist, so that both wrong-email and wrong-password take similar time.
  const dummyHash = hashPassword('not a real password');

  return {
    async login({ email, password } = {}) {
      if (typeof email !== 'string' || typeof password !== 'string') throw new HttpError(400, 'email and password are required');
      // A longer password is refused, never shortened: shortening would accept wrong endings.
      if (password.length > PASSWORD_MAX) throw new HttpError(400, `password must be at most ${PASSWORD_MAX} characters`);
      const user = await users.findByEmail(email.trim().toLowerCase());
      const ok = await verifyPassword(password, user?.passwordHash ?? await dummyHash);
      if (!user || !ok) throw new HttpError(401, 'wrong email or password');
      const token = createToken({ sub: user.userId, role: user.role }, config.jwtSecret, config.tokenTtlSeconds);
      return { accessToken: token, expiresIn: config.tokenTtlSeconds, role: user.role };
    },

    // The administrator is created from private settings at start-up (BR-01). There is no public way to do it.
    async ensureAdmin(admin) {
      if (!admin) return false;
      const email = normalizeEmail(admin.email);
      const password = requirePassword(admin.password);
      const existing = await users.findByEmail(email);
      // Never turn an existing customer into an administrator, and never pretend an administrator exists.
      if (existing && existing.role !== 'Administrator') {
        throw new Error('ADMIN_EMAIL already belongs to a customer account; choose another address');
      }
      if (existing) return false; // left unchanged, including its password
      return (await users.create({ email, passwordHash: await hashPassword(password), role: 'Administrator' })) !== null;
    },

    // Public registration always creates a Customer. A role sent by the client is ignored.
    async register({ email, password } = {}) {
      const cleanEmail = normalizeEmail(email);
      const passwordHash = await hashPassword(requirePassword(password));
      const user = await users.create({ email: cleanEmail, passwordHash, role: 'Customer' });
      if (!user) throw new HttpError(409, 'this email is already registered');
      return user;
    },
  };
}
