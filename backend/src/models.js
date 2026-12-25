import { DataTypes } from 'sequelize';

// The ORM models of the four tables. The SQL files in database/ create the schema (sequelize.sync() is
// never called), and these models describe it to the code. `underscored` maps designId to design_id, etc.
export function defineModels(sequelize) {
  // Functions, not shared objects: Sequelize writes the column name into each attribute object it is given.
  const id = () => ({ type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 });
  const text = () => ({ type: DataTypes.TEXT, allowNull: false });
  const uuid = () => ({ type: DataTypes.UUID, allowNull: false });
  const metres = () => ({ type: DataTypes.DECIMAL(6, 3), allowNull: false }); // read back as text by the driver
  const table = (tableName, extra = {}) => ({ tableName, underscored: true, timestamps: false, ...extra });

  const User = sequelize.define('User',
    { userId: id(), email: { ...text(), unique: true }, passwordHash: text(), role: text() }, table('users'));
  const Furniture = sequelize.define('Furniture',
    { furnitureId: id(), name: text(), category: text(), modelKey: text(), widthM: metres(), depthM: metres(), heightM: metres() },
    table('furniture'));
  const Design = sequelize.define('Design', { designId: id(), userId: uuid(), name: text() }, table('designs', { timestamps: true }));
  const DesignItem = sequelize.define('DesignItem',
    { itemId: id(), designId: uuid(), furnitureId: uuid(), posX: metres(), posZ: metres(), yawDeg: { type: DataTypes.INTEGER, allowNull: false } },
    table('design_items'));
  Design.hasMany(DesignItem, { as: 'items', foreignKey: 'designId' });

  return { User, Furniture, Design, DesignItem };
}
