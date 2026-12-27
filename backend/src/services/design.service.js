import { HttpError } from '../http/errors.js';
import { isUuid, requireText } from '../validation.js';
import { fitsRoom, roundMm } from '../../../shared/geometry.js';

// Nothing the client checked is trusted: every value of a design is checked again here (FR-11, BR-04).
const wrongItem = (index, reason) => new HttpError(400, `item ${index + 1}: ${reason}`);

function cleanDesign(body) {
  const { name, items } = body ?? {};
  const cleanName = requireText(name, 'name'); // at most 100 characters, as in the data model
  if (!Array.isArray(items)) throw new HttpError(400, 'items must be a list'); // an empty list is allowed (BR-06)
  const seen = new Set();
  return {
    name: cleanName,
    items: items.map((item, index) => {
      const { itemId, furnitureId, posX, posZ, yawDeg } = item ?? {};
      if (!isUuid(itemId) || !isUuid(furnitureId)) throw wrongItem(index, 'itemId and furnitureId must be UUIDs');
      if (seen.has(itemId.toLowerCase())) throw wrongItem(index, 'itemId is used twice');
      seen.add(itemId.toLowerCase());
      if (!Number.isFinite(posX) || !Number.isFinite(posZ)) throw wrongItem(index, 'posX and posZ must be numbers');
      if (!Number.isInteger(yawDeg) || yawDeg < 0 || yawDeg > 345 || yawDeg % 15 !== 0) {
        throw wrongItem(index, 'yawDeg must be 0 to 345 in steps of 15');
      }
      // Rounded first, so the stored position is exactly the one that is checked against the walls.
      return {
        itemId: itemId.toLowerCase(), furnitureId: furnitureId.toLowerCase(),
        posX: roundMm(posX), posZ: roundMm(posZ), yawDeg,
      };
    }),
  };
}

// The catalog entries as they are now: each must still exist, use an approved model and fit in the room.
function checkPlacement(items, catalog, approvedModels) {
  items.forEach((item, index) => {
    const entry = catalog.get(item.furnitureId);
    if (!entry) throw wrongItem(index, 'this furniture is no longer in the catalog');
    if (!approvedModels.has(entry.modelKey)) throw wrongItem(index, 'its 3D model is not approved');
    if (!fitsRoom(entry, item.posX, item.posZ, item.yawDeg)) throw wrongItem(index, 'it would go through a wall');
  });
}

// Business rules for designs. It depends on the repository's functions, not on the database, so the
// repository is passed in (dependency inversion).
export function createDesignService(designs, approvedModels) {
  // The same answer for "does not exist" and "not yours", so nobody learns which designs exist.
  const missing = () => new HttpError(404, 'design not found');

  return {
    list: (userId) => designs.listByOwner(userId),

    // UC-11: a new design of this user. The owner comes from the token, never from the request body.
    async create(userId, body) {
      const design = cleanDesign(body);
      const result = await designs.create(userId, design, (catalog) => checkPlacement(design.items, catalog, approvedModels));
      if (result.status === 'conflict') throw new HttpError(409, 'the design conflicts with a saved one; try again');
      return designs.findByOwner(userId, result.designId);
    },

    // UC-13: the same design gets the new name and pieces, or keeps the old ones untouched (BR-07).
    async update(userId, designId, body) {
      if (!isUuid(designId)) throw missing();
      const design = cleanDesign(body);
      const result = await designs.update(userId, designId, design, (catalog) => checkPlacement(design.items, catalog, approvedModels));
      if (result.status === 'missing') throw missing();
      if (result.status === 'conflict') throw new HttpError(409, 'the design conflicts with a saved one; try again');
      return this.get(userId, designId);
    },

    // UC-14: deleting it a second time is 404, like any design that is not there.
    async remove(userId, designId) {
      if (!isUuid(designId) || !(await designs.removeByOwner(userId, designId))) throw missing();
    },

    async get(userId, designId) {
      if (!isUuid(designId)) throw missing();
      const design = await designs.findByOwner(userId, designId);
      if (!design) throw missing();
      return design;
    },
  };
}
