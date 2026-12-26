// All database access for the furniture catalog, through the ORM.
export function createFurnitureRepository(db) {
  // DECIMAL columns arrive as text; the API returns numbers.
  const toEntry = (f) => ({
    furnitureId: f.furnitureId, name: f.name, category: f.category, modelKey: f.modelKey,
    widthM: Number(f.widthM), depthM: Number(f.depthM), heightM: Number(f.heightM),
  });

  return {
    async list() {
      const rows = await db.models.Furniture.findAll({ order: [['name', 'ASC'], ['furnitureId', 'ASC']] });
      return rows.map(toEntry);
    },

    async create(entry) {
      return toEntry(await db.models.Furniture.create(entry));
    },
  };
}
