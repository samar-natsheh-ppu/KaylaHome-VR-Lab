# Kayla Home VR Lab — Virtual Furniture Planner

Software Engineering Laboratory project, **Track A (Virtual Reality, Meta Quest 2)**. Customers arrange ready-made
furniture in one virtual living room, save their designs and reopen them. An administrator manages the furniture
catalog from a web page.

**Live application:** https://kayla-home-vr.onrender.com (administrator page: `/admin.html`).

## What it does

- One fixed living room: 4.40 m wide, 3.70 m deep, 2.75 m high.
- **Customer:** register, sign in, browse the catalog; place, move, rotate (15° steps) and remove furniture; save,
  reopen, update and delete their own designs. In the headset this is done with hand tracking.
- **Administrator:** add, edit and delete catalog entries. Each entry uses one of five approved models.

Out of scope: AI generation, AR, controllers, room building, payments, asset uploads and a native app (APK). The
application runs in the headset's browser.

## Technology

| Part | Technology |
|---|---|
| VR client and administrator page | JavaScript, HTML/CSS, Three.js, WebXR |
| Backend | Node.js 24, Express, REST/JSON, JWT, scrypt |
| Database | PostgreSQL 18 with Sequelize |
| Tests | Node.js test runner, Playwright with an emulated headset, Postman |
| Delivery | Docker Compose, GitHub Actions, Render |

| Folder | Content |
|---|---|
| `frontend/` | 3D planner and administrator page |
| `backend/` | routes, services, repositories |
| `database/` | versioned SQL schema and seed |
| `shared/` | room rules and approved models, used by both sides |
| `tests/` | system test and [traceability matrix](tests/README.md) |
| `postman/` | API collection and environment template |
| `docs/` | [API](docs/API.md), [deployment](docs/DEPLOYMENT.md) |

## Run with Docker Compose

Needs Docker Desktop. Commands are for PowerShell, in the project folder.

```powershell
Copy-Item .env.example .env
```

Open `.env` and set your own values:

| Variable | Value |
|---|---|
| `POSTGRES_PASSWORD` | a long random password |
| `JWT_SECRET` | at least 32 random characters |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | the first administrator; password of 12 characters or more |
| `APP_PORT`, `DB_HOST_PORT` | optional; default 3000 and 55432 |

```powershell
docker compose up -d --build --wait
```

Open http://localhost:3000 (planner) and http://localhost:3000/admin.html (administrator). The database tables and
five catalog entries are created at start-up. `.env` is never committed.

### Data persistence

The database is kept in the Docker volume `dbdata`. This removes the containers and keeps the data:

```powershell
docker compose down
docker compose up -d --wait
```

`docker compose down -v` also deletes the volume and **all data**. CI checks on every change that a record survives
new containers.

## Use in the headset

WebXR needs HTTPS, so open the live address in the Quest Browser, sign in, press **ENTER VR** and use pinch gestures.
`http://localhost` works on the computer itself, not from the headset.

## API

See [docs/API.md](docs/API.md). To run the Postman tests against the running Compose stack, give the two
administrator values from your `.env`:

```powershell
npx --yes newman@6.2.3 run postman/KaylaHomeVR.postman_collection.json -e postman/KaylaHomeVR.postman_environment.template.json --env-var "adminEmail=<ADMIN_EMAIL>" --env-var "adminPassword=<ADMIN_PASSWORD>"
```

Or import both files into Postman, fill in your own copy of the environment and run the collection. Each run leaves
two test customer accounts in the database, so run it against a local database.

## Tests

```powershell
npm ci
npm ci --prefix frontend
npm ci --prefix backend
npm test --prefix frontend
```

The server tests and the system test need an empty PostgreSQL database whose name ends in `_test`, given in
`TEST_DATABASE_URL` or `E2E_DATABASE_URL`. **They delete its data.**

```powershell
npm test --prefix backend
npm run test:e2e:strict
```

The system test also needs Google Chrome. What is covered and what is not is listed in
[tests/README.md](tests/README.md).

## Delivery

Every pull request and push to `main` runs lint, the browser-code, server and system tests and a Compose check.
After they pass on `main`, the site is deployed to Render and checked over HTTPS. Setup is described in
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## How we work

1. Pick an assigned Jira issue (project `KVR`) and read its acceptance criteria.
2. Branch from `main`: `feature/<JIRA-KEY>-short-description`.
3. Put the Jira key in each commit message.
4. Open a pull request; the other team member reviews it. Each person commits from their own account.
5. Merge after approval. No direct pushes to `main`.
