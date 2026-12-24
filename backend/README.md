# Backend (planned, no code yet)

One Node.js / Express application backed by PostgreSQL.

- **Routes / controllers:** HTTP handling for authentication, furniture and designs.
- **Services:** business rules (roles, ownership, room bounds, catalog references).
- **Repositories:** parameterized SQL through `pg`, including the owner-filtered design repository.

Authorization (JWT and role checks) is decided on the server. Database scripts live in `database/`.
