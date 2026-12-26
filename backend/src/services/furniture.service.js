// Business rules for the catalog. The repository is passed in, so tests can use a fake one.
export function createFurnitureService(furniture) {
  return {
    list: () => furniture.list(),
  };
}
