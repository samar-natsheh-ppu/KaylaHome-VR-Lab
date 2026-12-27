// REPOSITORY PATTERN: the only file that reads designs from the database (through the ORM). The service gets
// an object with these functions, so a test can give it a fake one. Every query is filtered by the owner
// (BR-02).
export function createDesignRepository(db) {
  const { Design, DesignItem, Furniture } = db.models;
  // DECIMAL columns arrive as text; the API returns numbers.
  const toItem = (i) => ({ itemId: i.itemId, furnitureId: i.furnitureId, posX: Number(i.posX), posZ: Number(i.posZ), yawDeg: i.yawDeg });

  // The catalog rows are locked (FOR SHARE) until the commit, so an entry cannot be deleted or change its
  // model between the check and the insert. check(entries) throws to cancel the transaction.
  async function checkCatalog(items, check, transaction) {
    const entries = await Furniture.findAll({
      where: { furnitureId: items.map((i) => i.furnitureId) }, transaction, lock: transaction.LOCK.SHARE,
    });
    check(new Map(entries.map((f) => [f.furnitureId,
      { modelKey: f.modelKey, widthM: Number(f.widthM), depthM: Number(f.depthM) }])));
  }

  // BR-06: everything inside happens together or not at all. A piece ID that another design already uses, or a
  // reference that vanished, is a conflict.
  async function atomically(work) {
    try {
      return await db.sequelize.transaction(work);
    } catch (err) {
      if (['23503', '23505'].includes(err.parent?.code)) return { status: 'conflict' };
      throw err;
    }
  }

  return {
    async listByOwner(userId) {
      const designs = await Design.findAll({ where: { userId }, order: [['updatedAt', 'DESC'], ['designId', 'ASC']] });
      return designs.map((d) => ({ designId: d.designId, name: d.name, updatedAt: d.updatedAt }));
    },

    // BR-06: the design and its pieces are stored together or not at all.
    // Returns { status: 'ok', designId } or { status: 'conflict' }.
    create(userId, { name, items }, check) {
      return atomically(async (transaction) => {
        await checkCatalog(items, check, transaction);
        const { designId } = await Design.create({ userId, name }, { transaction });
        await DesignItem.bulkCreate(items.map((i) => ({ ...i, designId })), { transaction });
        return { status: 'ok', designId };
      });
    },

    // UC-13: a new name and a complete new set of pieces for the same design. The design row is locked first
    // (FOR UPDATE), so two updates of one design run one after the other and their pieces are never mixed.
    // Returns { status: 'ok' }, { status: 'missing' } (no such design of this user) or { status: 'conflict' }.
    update(userId, designId, { name, items }, check) {
      return atomically(async (transaction) => {
        const own = await Design.findOne({ where: { designId, userId }, transaction, lock: transaction.LOCK.UPDATE });
        if (!own) return { status: 'missing' };
        await checkCatalog(items, check, transaction);
        await Design.update({ name }, { where: { designId, userId }, transaction }); // also moves updated_at
        await DesignItem.destroy({ where: { designId }, transaction });
        await DesignItem.bulkCreate(items.map((i) => ({ ...i, designId })), { transaction });
        return { status: 'ok' };
      });
    },

    // UC-14: one statement with the owner in it; the database deletes its items with it (ON DELETE CASCADE).
    // False both for a design that does not exist and for a design of somebody else.
    async removeByOwner(userId, designId) {
      return (await Design.destroy({ where: { designId, userId } })) === 1;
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
