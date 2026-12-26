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

    // Returns { status: 'ok', entry }, { status: 'missing' } or { status: 'referenced' }.
    // FOR UPDATE locks the row, so no design can start using it while we decide.
    async update(furnitureId, entry) {
      return db.sequelize.transaction(async (transaction) => {
        const current = await db.models.Furniture.findByPk(furnitureId, { transaction, lock: transaction.LOCK.UPDATE });
        if (!current) return { status: 'missing' };
        if (current.modelKey !== entry.modelKey && await db.models.DesignItem.count({ where: { furnitureId }, transaction })) {
          return { status: 'referenced' };
        }
        await current.update(entry, { transaction });
        return { status: 'ok', entry: toEntry(current) };
      });
    },

    // Returns 'ok', 'missing' or 'referenced'. The foreign key design_items → furniture (ON DELETE RESTRICT)
    // does the reference check inside the DELETE itself, so a design saved at the same moment cannot slip in.
    async remove(furnitureId) {
      try {
        return (await db.models.Furniture.destroy({ where: { furnitureId } })) ? 'ok' : 'missing';
      } catch (err) {
        if (['23001', '23503'].includes(err.parent?.code)) return 'referenced'; // restrict / foreign key violation
        throw err;
      }
    },
  };
}
