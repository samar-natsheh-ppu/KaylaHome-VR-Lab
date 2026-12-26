// All database access for users goes through the ORM (values are always bound, never joined into SQL text).
export function createUserRepository(db) {
  return {
    // Returns the new user, or null if the email already exists.
    async create({ email, passwordHash, role = 'Customer' }) {
      try {
        const user = await db.models.User.create({ email, passwordHash, role });
        return { userId: user.userId, email: user.email, role: user.role };
      } catch (err) {
        if (err.name === 'SequelizeUniqueConstraintError') return null;
        throw err;
      }
    },

    async findByEmail(email) {
      return db.models.User.findOne({ where: { email }, raw: true });
    },
  };
}
