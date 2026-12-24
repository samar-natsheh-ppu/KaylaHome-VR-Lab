# Kayla Home VR Lab — Virtual Furniture Planner

**Status: Planning. No application code yet.**

Software Engineering Laboratory project, **Track A (Virtual Reality, Meta Quest 2)**. Customers arrange ready-made furniture in one virtual living room, save their designs and reopen them. An administrator manages the furniture catalog from a simple web page.

## Scope

- One fixed living room: 4.40 m wide, 3.70 m deep, 2.75 m high.
- **Customer:** register, sign in, browse the catalog; place, move, rotate (15° steps) and remove furniture with hand tracking; save, reopen, update and delete their own designs.
- **Administrator:** sign in and add, edit and delete catalog entries. Each entry uses an approved model.
- Four tables: Users, Furniture, Designs, DesignItems.
- Two design patterns: Repository (owner-scoped design access) and Observer (selection changes).

**Out of scope:** AI generation, AR, controllers, room building, other rooms, payments, suppliers, custom furniture, asset uploads and advanced rendering.

## Delivery and technology

The client runs in the Quest 2 browser over HTTPS (WebXR, hand tracking). Hand tracking on the headset has not been verified yet.

| Part | Technology |
|---|---|
| VR client and admin page | JavaScript, HTML/CSS, Three.js, WebXR |
| Backend | Node.js, Express, REST/JSON, JWT |
| Database | PostgreSQL, parameterized SQL through `pg` |
| Tests | Node.js test runner, Postman for the deployed API |
| Delivery | Docker Compose (app + database), GitHub Actions |

## Folders

| Folder | Planned content |
|---|---|
| `frontend/` | Three.js VR client and the HTML/CSS/JS admin page |
| `backend/` | Express routes, services, repositories |
| `database/` | Versioned SQL schema and seed scripts |
| `tests/` | Unit and integration tests, manual device checks |

`docker-compose.yml` and `.github/workflows/` will be added with their own tasks.

## How we work

1. Pick an assigned Jira issue and read its acceptance criteria.
2. Branch from `main`: `feature/<JIRA-KEY>-short-description`.
3. Put the Jira key in each commit message.
4. Open a pull request. The other team member reviews it. Each person commits from her own account.
5. Merge after approval. No direct pushes to `main`.

Jira statuses: To Do → In Progress → Code Review → Done.

**Done** means: acceptance criteria and relevant tests pass, the author can explain and change the code, the pull request is reviewed and merged, and the issue is updated.
