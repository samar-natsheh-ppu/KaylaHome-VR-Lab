import { HttpError } from '../http/errors.js';
import { requireText } from '../validation.js';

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

  return {
    list: () => furniture.list(),
    create: async (input) => furniture.create(cleanEntry(input)),
  };
}
