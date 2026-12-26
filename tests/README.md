# Tests (KVR-21)

| Level | Where | Run with |
|---|---|---|
| Unit and integration, browser code | `frontend/test/` | `npm test --prefix frontend` |
| Unit and integration, server and database | `backend/test/` | `npm test --prefix backend` (needs `TEST_DATABASE_URL`) |
| System: desktop Chrome and emulated Quest 2 | `tests/e2e/app.e2e.mjs` | `npm run test:e2e` (needs `E2E_DATABASE_URL` and Google Chrome) |

Run `npm ci` in `frontend/`, `backend/` and here at the repository root first.

The database URLs must point to a **throw-away** PostgreSQL database on this computer whose name ends with `_test`
(`_e2e_test` for the system test). Both suites **delete the project tables** of that database. Never use the
development database.

```powershell
docker run --rm -d --name kvr21-testdb -e POSTGRES_USER=ci_user -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=kaylahome_lab_test --tmpfs /var/lib/postgresql -p 127.0.0.1:55512:5432 postgres:18
$i = 0; do { Start-Sleep -Seconds 2; docker exec kvr21-testdb pg_isready -h 127.0.0.1 -U ci_user; $i++ } until ($LASTEXITCODE -eq 0 -or $i -ge 30)
docker exec kvr21-testdb createdb -U ci_user kaylahome_lab_e2e_test
$env:TEST_DATABASE_URL = "postgres://ci_user@127.0.0.1:55512/kaylahome_lab_test"
$env:E2E_DATABASE_URL = "postgres://ci_user@127.0.0.1:55512/kaylahome_lab_e2e_test"
```

The system test starts the application itself on free ports, makes its own passwords for each run and reports
every scenario as `PASS`, `FAIL` or `BLOCKED` (the feature is not in this version). `BLOCKED` is never a pass.
It finds out by itself whether "Remove" and "Save" exist (TC-10, TC-11). Scenarios for opening, updating and deleting a saved
design (TC-12 to TC-14) are **not written yet**.

## Requirements traceability

**Preliminary.** Measured on 26 December 2026 on `main` at `c3ff44b` (KVR-17 merged) plus these tests: browser
code 105/105, server 108/108, system 33 passed, 0 failed, 5 blocked. "Trial" means a temporary local copy of the
same with pull request 16 (KVR-14, not merged) added: 115/115, 108/108, system 35 passed, 0 failed, 3 blocked. A
trial result is not a result of `main`.

Status: **Passed**, **Failed**, **Not Executed** (possible, but not run here), **Blocked** (by Dependency: the
feature or environment does not exist yet). Status is always for `main`. A requirement is covered only when all its
rows are Passed.

Files: `B:` = `backend/test/…test.js`, `F:` = `frontend/test/…test.js`, `S` = the system test (scenario ID as printed).

### Functional requirements

| Requirement | UC / TC | Type | Test (file: name) | Expected result | Actual result | Status |
|---|---|---|---|---|---|---|
| FR-01 register | UC-01 / TC-01 | Integration | B:register.api "TC-01: …"; B:concurrency.api "the same address registered many times" | One Customer account; duplicate and invalid input create nothing | As expected; 8 parallel requests gave one 201 and seven 409 | Passed |
| FR-01 | UC-01 / TC-01 | Unit | B:validation.unit; B:password.unit | Email normalized; password 12–128 characters | As expected at both limits | Passed |
| FR-01 | UC-01 / TC-01 | System (desktop) | S TC-01 | Message shown, second registration refused | As expected | Passed |
| FR-02 sign in and out | UC-02 / TC-02 | Integration | B:login.api; B:jwt.unit; B:auth-hardening.api | Token and role; wrong credentials 401; limit 429 | As expected | Passed |
| FR-02 | UC-02 / TC-02 | Unit (browser) | F:session "TC-02: …" | Sign-out clears the token | As expected | Passed |
| FR-02 | UC-02 / TC-02 | System (desktop) | S TC-02 (customer, administrator, expired session) | Role view opens; sign-out and expiry return to sign-in | As expected (expiry with a 5-second token) | Passed |
| FR-03 browse catalog | UC-03 / TC-03 | Integration | B:furniture-list.api "TC-03: …" | Signed-in users read database entries; others 401 | As expected | Passed |
| FR-03 | UC-03 / TC-03 | System (desktop) | S TC-03, BR-07 network and missing model | New entry appears after Refresh; errors shown | As expected | Passed |
| FR-04 add entry | UC-04 / TC-04 | Integration | B:furniture-add.api; B:furniture-service.unit | Created with the approved model's size; invalid input 400 | As expected | Passed |
| FR-04 | UC-04 / TC-04 | System (desktop) | S TC-04 | Administrator adds through the page | As expected | Passed |
| FR-05 edit entry | UC-05 / TC-05 | Integration | B:furniture-edit.api | Name saved; used entry keeps its model (409); missing 404 | As expected, also during a concurrent save | Passed |
| FR-05 | UC-05 / TC-05 | System (desktop) | S TC-05, TC-06 (used entry) | Edit through the page; refusal shown | As expected | Passed |
| FR-06 delete entry | UC-06 / TC-06 | Integration | B:furniture-delete.api; B:concurrency.api "two deletes of one entry" | Unused deleted; used 409; second delete 404 | As expected | Passed |
| FR-06 | UC-06 / TC-06 | System (desktop) | S TC-06 | Nothing deleted without confirmation | As expected | Passed |
| FR-07 place | UC-07 / TC-07 | Unit | F:placement; F:geometry | Distinct pieces; outside the walls refused | As expected | Passed |
| FR-07 | UC-07 / TC-07 | System (desktop, emulated VR) | S TC-07 | Two chairs placed by click and by pinch | As expected | Passed |
| FR-07 | UC-07 / TC-07 | Device (Quest 2) | manual | Placing works with real hands | Not tried with the application | Not Executed |
| FR-08 move | UC-08 / TC-08 | Unit | F:move "TC-08: …" | Only the selected piece moves; invalid keeps the old position | As expected | Passed |
| FR-08 | UC-08 / TC-08 | System (desktop, emulated VR) | S TC-08 | Same, through the screen | As expected | Passed |
| FR-08 | UC-08 / TC-08 | Device (Quest 2) | manual | Moving works with real hands | Not tried | Not Executed |
| FR-09 rotate | UC-09 / TC-09 | Unit | F:rotate "TC-09: …"; F:geometry | +15° mod 360; past a wall refused | As expected | Passed |
| FR-09 | UC-09 / TC-09 | System (desktop, emulated VR) | S TC-09 | Only the selected piece turns; button disabled without a selection | As expected | Passed |
| FR-09 | UC-09 / TC-09 | Device (Quest 2) | manual | Rotate works with real hands | Not tried with the application (an earlier separate trial rotated one cube) | Not Executed |
| FR-10 remove | UC-10 / TC-10 | Unit, System | F:remove (added by KVR-14); S TC-10 | Only the selected piece goes; unavailable without a selection | Not on main. Trial: passed (desktop and emulated VR) | Blocked (KVR-14, PR 16) |
| FR-11 save | UC-11 / TC-11 | Integration | B:design-save.api; B:design-save.unit | Owned design and pieces stored in one transaction; invalid input stores nothing | As expected, including rollback when storing a piece fails | Passed |
| FR-11 | UC-11 / TC-11 | Unit (browser) | F:design-save | Sent once; failure keeps the room and the name | As expected | Passed |
| FR-11 | UC-11 / TC-11 | System (desktop, emulated VR) | S TC-11, XSS (design name) | Save from the panel and by pinch; blank name stores nothing | As expected | Passed |
| FR-11 | UC-11 / TC-11 | Device (Quest 2) | manual | Saving works with real hands | Not tried | Not Executed |
| FR-12 list and open | UC-12 / TC-12 | Integration (API) | B:design-read.api; B:design-service.unit; B:security.api "BR-02" | Only own designs listed and read; others 404 | As expected | Passed |
| FR-12 | UC-12 / TC-12 | System | S TC-12 (not written) | The chosen layout is restored in the room | No screen yet | Blocked (KVR-18) |
| FR-13 update | UC-13 / TC-13 | Integration, System | not written | Same ID, new content; rejected update changes nothing | Feature does not exist | Blocked (KVR-19) |
| FR-14 delete design | UC-14 / TC-14 | Integration | B:database "deleting a design deletes its items" | Items go with the design (database rule only) | As expected | Passed |
| FR-14 | UC-14 / TC-14 | Integration, System | not written | Owner deletes after confirming; others unchanged; non-owned 404 | Feature does not exist | Blocked (KVR-20) |

### Business rules

| Rule | Type | Test | Expected result | Actual result | Status |
|---|---|---|---|---|---|
| BR-01 roles at registration, unique email | Integration | B:register.api; B:concurrency.api; B:login.api | Always Customer; one account per normalized email; administrator from seed | As expected | Passed |
| BR-02 role and ownership from the session | Integration | B:security.api "NT-02", "BR-02"; B:design-read.api; B:design-save.api "owner comes from the token"; S BR-02 | Client-named owner ignored; other users' data unreachable | As expected for existing routes | Passed |
| BR-02 update and delete of own designs only | Integration | not written | Non-owned 404 | Routes do not exist | Blocked (KVR-19, KVR-20) |
| BR-03 room and models | Unit | F:models; B:furniture-service.unit | 4.40 × 3.70 × 2.75 m, floor-centred models, heights under the ceiling | As expected in code | Passed |
| BR-03 physical scale | Device | manual | A known length matches a physical measurement | Not measured | Not Executed |
| BR-04 pieces, yaw, walls, overlap | Unit, Integration | F:placement; F:rotate; F:geometry; B:database "yaw" | Own instance ID, 15° steps, inside the walls | As expected for every model and angle | Passed |
| BR-05 approved models and referenced entries | Integration, Unit | B:furniture-add/edit/delete.api; B:furniture-service.unit | Size from the model; referenced entry kept | As expected | Passed |
| BR-06 local until saved, atomic save | Integration | B:design-save.api; S TC-11 | Design and pieces committed together or not at all; empty design allowed | As expected | Passed |
| BR-06 atomic update; delete removes the items | Integration | not written; B:database "deleting a design" | Update commits or rolls back as a whole | Update and delete do not exist | Blocked (KVR-19, KVR-20) |
| BR-07 failures reported, last layout kept | System | S BR-07; F:catalog; F:move | Error shown; invalid edit changes nothing; missing model unavailable | As expected | Passed |
| BR-07 failed save keeps the room | System, Unit | S BR-07 (expired token at save); F:design-save | Room kept and returns after signing in again | As expected | Passed |

### Non-functional requirements

Targets are quoted from the SRS; none were added.

| Requirement | Measure (SRS) | Method | Measured | Status | Limits of this measurement |
|---|---|---|---|---|---|
| NFR-01 salted hashes, expired or invalid credentials rejected | NT-01 | B:password.unit, B:security.api (tokens, logs), B:jwt.unit | scrypt hashes, different per account; 6 kinds of bad token all 401; no password, hash or token in logs | Passed | Logs of the application process only |
| NFR-01 no secrets in the repository | NT-01 | B:project-rules.unit | No tracked `.env`, key or token pattern found | Passed | Pattern search of current files; a manual search of the history found nothing either |
| NFR-02 401, 403, 404 | NT-02: two customers and one administrator | B:security.api "NT-02", B:design-read.api, S NT-02 | As required on every existing route | Passed | Update and delete routes of designs do not exist yet |
| NFR-03 19 of 20 reads within 2 s with 10 entries and 20 pieces | NT-03: 20 timings per read | S NT-03 | 20/20 for catalog, design list and design open; slowest 14 ms | Not Executed | **Localhost only.** The SRS demo network and a deployment (KVR-22) were not measured |
| NFR-04 both students do all six actions on Quest 2 | NT-04 | manual on the headset | — | Not Executed | Needs both students and the headset; emulation does not count |
| NFR-05 same IDs, positions, rotations after a save | NT-05 | S NT-05 | Identical after a restart of the server | Passed | Server restart; reads through the API |
| NFR-05 reopening the client restores the layout | NT-05 | not written | — | Blocked (KVR-18) | No screen to open a design |
| NFR-05 a rejected save leaves stored data unchanged | NT-05 | B:design-save.api | A refused or failed save stores nothing; rejected update not possible yet | Blocked (KVR-19) | New saves pass; updates do not exist |
| NFR-06 installed APK launches on Quest 2 | NT-06 | install and run on the device | — | Not Executed | The SRS says APK, but the project is now a WebXR web client. The requirement needs a recorded SRS change before it can be tested |
| NFR-07 separate layers | NT-07 | B:project-rules.unit; review | No forbidden imports between routes, services and repositories | Passed | Checks imports only |
| NFR-07 core suites pass in CI before merge | NT-07 | CI workflow | CI runs the server suite and the Compose check, **not** the browser-code suite or the system test | Failed | Changing the workflow belongs to KVR-22 |
| Section 2.5: the production system uses HTTPS | — | deployment | — | Blocked (KVR-22) | No deployment yet |

### What the emulated headset does and does not show

`S` uses Meta IWER with hand input: entering and leaving VR, choosing from the VR menu, placing, moving, rotating
(and, in the trial, removing and saving) by pinch, grey buttons not acting on the room behind them, and an
untracked hand doing nothing. It does **not** show real hand tracking, comfort, scale or speed on a Quest 2.

The only physical test so far (23 December 2026, `experiments/KVR-2-webxr-feasibility/`) was a separate
experiment with one cube and one tester: the session opened, a pinch selected the cube and a button rotated it.
The application itself has not been tried on a headset.

### Differences and gaps found (nothing here was changed in the application)

| Finding | Belongs to |
|---|---|
| CI does not run the browser-code suite or the system test (NFR-07) | KVR-22 |
| The SRS still describes Unity, an APK and Entity Framework; the project uses WebXR and Sequelize (affects NFR-06) | SRS change record in the final report |
| The SRS example error body is `{"code","message"}`; the API answers `{"error"}` | Team decision: change the SRS or the API |
| The SRS column type is `NUMERIC(8,3)`; the schema uses `NUMERIC(6,3)` (enough for a 4.40 m room) | SRS change record |
| The root `README.md` still says that there is no application code | KVR-23 |
| `database.test.js` has a test named "NFR-03" that measures no time; it is not counted for NFR-03 above | Testing (rename when that file is next edited) |

