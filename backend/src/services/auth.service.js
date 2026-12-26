import { HttpError } from '../http/errors.js';
import { hashPassword } from '../security/password.js';
import { normalizeEmail, requirePassword } from '../validation.js';

// Business rules for accounts (BR-01). The repository is passed in, so tests can use a fake one.
export function createAuthService(users) {
  return {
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
