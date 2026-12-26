// REPOSITORY PATTERN: the only file that reads designs from the database (through the ORM). The service gets
// an object with these functions, so a test can give it a fake one. Every query is filtered by the owner
// (BR-02). Replacing (KVR-19) and deleting (KVR-20) a design are added here later.
export function createDesignRepository(db) {
  const { Design, DesignItem, Furniture } = db.models;
  // DECIMAL columns arrive as text; the API returns numbers.
  const toItem = (i) => ({ itemId: i.itemId, furnitureId: i.furnitureId, posX: Number(i.posX), posZ: Number(i.posZ), yawDeg: i.yawDeg });

  return {
    async listByOwner(userId) {
      const designs = await Design.findAll({ where: { userId }, order: [['updatedAt', 'DESC'], ['designId', 'ASC']] });
      return designs.map((d) => ({ designId: d.designId, name: d.name, updatedAt: d.updatedAt }));
    },

    // BR-06: the design and its pieces are stored together or not at all. The catalog rows are locked
    // (FOR SHARE) until the commit, so an entry cannot be deleted or change its model between the check and
    // the insert. check(entries) throws to cancel. Returns { status: 'ok', designId } or { status: 'conflict' }.
    async create(userId, { name, items }, check) {
      try {
        return await db.sequelize.transaction(async (transaction) => {
          const entries = await Furniture.findAll({
            where: { furnitureId: items.map((i) => i.furnitureId) }, transaction, lock: transaction.LOCK.SHARE,
          });
          check(new Map(entries.map((f) => [f.furnitureId,
            { modelKey: f.modelKey, widthM: Number(f.widthM), depthM: Number(f.depthM) }])));
          const { designId } = await Design.create({ userId, name }, { transaction });
          await DesignItem.bulkCreate(items.map((i) => ({ ...i, designId })), { transaction });
          return { status: 'ok', designId };
        });
      } catch (err) {
        // A piece ID that another design already uses, or a reference that vanished.
        if (['23503', '23505'].includes(err.parent?.code)) return { status: 'conflict' };
        throw err;
      }
    },

    // Null both for a design that does not exist and for a design of somebody else.
    async findByOwner(userId, designId) {
      const design = await Design.findOne({
        where: { designId, userId },
        include: [{ model: DesignItem, as: 'items' }],
        order: [[{ model: DesignItem, as: 'items' }, 'itemId', 'ASC']],
      });
      if (!design) return null;
      const { name, createdAt, updatedAt, items } = design;
      return { designId, name, createdAt, updatedAt, items: items.map(toItem) };
    },
  };
}
