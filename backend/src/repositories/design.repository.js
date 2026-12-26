// REPOSITORY PATTERN: the only file that reads designs from the database (through the ORM). The service gets
// an object with these functions, so a test can give it a fake one. Every query is filtered by the owner
// (BR-02). Saving (KVR-17), replacing (KVR-19) and deleting (KVR-20) a design are added here later.
export function createDesignRepository(db) {
  const { Design, DesignItem } = db.models;
  // DECIMAL columns arrive as text; the API returns numbers.
  const toItem = (i) => ({ itemId: i.itemId, furnitureId: i.furnitureId, posX: Number(i.posX), posZ: Number(i.posZ), yawDeg: i.yawDeg });

  return {
    async listByOwner(userId) {
      const designs = await Design.findAll({ where: { userId }, order: [['updatedAt', 'DESC'], ['designId', 'ASC']] });
      return designs.map((d) => ({ designId: d.designId, name: d.name, updatedAt: d.updatedAt }));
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
