import { HttpError } from '../http/errors.js';
import { isUuid, requireText } from '../validation.js';

// Business rules for the catalog. The repository is passed in, so tests can use a fake one.
export function createFurnitureService(furniture, approvedModels) {
  // BR-05: an entry points at an approved model, and its size comes from that model, not from the client.
  function cleanEntry({ name, category, modelKey } = {}) {
    const model = approvedModels.get(modelKey);
    if (!model) throw new HttpError(400, 'modelKey must be one of the approved models');
    return {
      name: requireText(name, 'name'),
      category: requireText(category, 'category', 50),
      modelKey,
      widthM: model.widthM,
      depthM: model.depthM,
      heightM: model.heightM,
    };
  }

  const missing = () => new HttpError(404, 'furniture not found');

  return {
    list: () => furniture.list(),
    create: async (input) => furniture.create(cleanEntry(input)),

    // FR-05: a used entry may be renamed, but it keeps its model, because saved designs were made with it.
    async update(id, input) {
      if (!isUuid(id)) throw missing();
      const result = await furniture.update(id, cleanEntry(input));
      if (result.status === 'missing') throw missing();
      if (result.status === 'referenced') throw new HttpError(409, 'this entry is used in a saved design, so its model cannot change');
      return result.entry;
    },

    // FR-06: only an entry that no saved design uses can be deleted.
    async remove(id) {
      if (!isUuid(id)) throw missing();
      const status = await furniture.remove(id);
      if (status === 'missing') throw missing();
      if (status === 'referenced') throw new HttpError(409, 'this entry is used in a saved design and cannot be deleted');
    },
  };
}
