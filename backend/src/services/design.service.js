import { HttpError } from '../http/errors.js';
import { isUuid } from '../validation.js';

// Business rules for designs. It depends on the repository's functions, not on the database, so the
// repository is passed in (dependency inversion).
export function createDesignService(designs) {
  // The same answer for "does not exist" and "not yours", so nobody learns which designs exist.
  const missing = () => new HttpError(404, 'design not found');

  return {
    list: (userId) => designs.listByOwner(userId),

    async get(userId, designId) {
      if (!isUuid(designId)) throw missing();
      const design = await designs.findByOwner(userId, designId);
      if (!design) throw missing();
      return design;
    },
  };
}
