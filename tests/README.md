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

The system test starts the application itself on free ports, makes its own passwords for each run and prints
`PASS` or `FAIL` for every scenario. A missing feature makes its scenario fail; no scenario is conditional or
skipped. The summary line keeps a `BLOCKED` count for the CI gate of KVR-22; it is always 0 now.

## Results

Measured on 27 December 2026 on `main` at `2feec63` (KVR-14, KVR-18, KVR-19 and KVR-20 merged) plus these
tests, on one Windows 11 computer with Node 24, PostgreSQL 18 in Docker and Google Chrome.

| Suite | Passed | Failed | Skipped | Blocked |
|---|---|---|---|---|
| Browser code (`frontend/test/`) | 153 | 0 | 0 | 0 |
| Server and database (`backend/test/`) | 128 | 0 | 0 | 0 |
| System (`tests/e2e/`, desktop Chrome and emulated Quest 2) | 56 | 0 | 0 | 0 |

The system test gave the same result on Windows 11 and in a Linux container (Ubuntu 24.04, Node 24, Google
Chrome, no graphics card); it also passed on GitHub Actions (commit 10a4025, 27 December 2026). Without a
graphics card the test draws fewer pixels and no edge smoothing, and pauses longer, because every frame is computed
by the processor. In the container a run finished on 4 processors (the size of GitHub's runner for a public
repository) in about 12 minutes while a second run shared the computer; on 2 processors it had not finished after 15
minutes, with no failed scenario up to then.

`npm audit` reported no known vulnerability for the root, `frontend/` and `backend/` packages on that date.

## Requirements traceability

Status: **Passed**, **Failed**, **Skipped**, **Blocked** (something the check needs does not exist yet),
**Not Executed** (possible, but not run). A requirement is fully verified only when all its rows are Passed.

Files: `B:` = `backend/test/…test.js`, `F:` = `frontend/test/…test.js`, `S` = the system test (scenario ID as
printed). "Desktop" and "emulated VR" mean the system test; neither is evidence about a physical headset.

### Functional requirements

| Requirement | Test case | Type | Test file or scenario | Expected result | Actual result | Status | Limitations |
|---|---|---|---|---|---|---|---|
| FR-01 register | TC-01 | Unit, API | B:register.api, validation.unit, password.unit, concurrency.api | One Customer account; duplicate and invalid input create nothing; password 12–128 characters | As expected; 8 parallel requests gave one 201 and seven 409 | Passed | — |
| FR-01 | TC-01 | System | S TC-01 (desktop) | Message shown, second registration refused | As expected | Passed | — |
| FR-02 sign in and out | TC-02 | Unit, API | B:login.api, jwt.unit, auth-hardening.api; F:session | Token and role; wrong credentials 401; limit 429; sign-out clears the token | As expected | Passed | — |
| FR-02 | TC-02 | System | S TC-02 (customer, administrator, expired session) | Role view opens; sign-out and expiry return to sign-in | As expected | Passed | Expiry tried with a 5-second token |
| FR-03 browse catalog | TC-03 | API, System | B:furniture-list.api; S TC-03, BR-07 | Signed-in users read database entries; a new entry appears after Refresh; errors shown | As expected | Passed | — |
| FR-04 add entry | TC-04 | Unit, API, System | B:furniture-add.api, furniture-service.unit; F:furniture-add; S TC-04 | Created with the approved model's size; invalid input 400 | As expected | Passed | — |
| FR-05 edit entry | TC-05 | API, System | B:furniture-edit.api; F:furniture-edit; S TC-05, TC-06 (used entry) | Name saved; a used entry keeps its model (409) | As expected | Passed | — |
| FR-06 delete entry | TC-06 | API, System | B:furniture-delete.api, concurrency.api; F:furniture-delete; S TC-06 | Deleted only after confirming; a used entry is kept (409) | As expected | Passed | — |
| FR-07 place | TC-07 | Unit, System | F:placement, geometry; S TC-07 (desktop, emulated VR) | Distinct pieces; outside the walls refused | As expected | Passed | — |
| FR-07 | TC-07 | Device | manual on Quest 2 | Placing works with real hands | Reported as working on the deployed site, 27 December | Passed | One tester (Samar); no per-step record |
| FR-08 move | TC-08 | Unit, System | F:move; S TC-08 (desktop, emulated VR) | Only the selected piece moves; invalid keeps the old position | As expected | Passed | — |
| FR-08 | TC-08 | Device | manual on Quest 2 | Moving works with real hands | Reported as working on the deployed site, 27 December | Passed | One tester (Samar); no per-step record |
| FR-09 rotate | TC-09 | Unit, System | F:rotate, geometry; S TC-09 (desktop, emulated VR) | +15° mod 360; past a wall refused; disabled without a selection | As expected | Passed | — |
| FR-09 | TC-09 | Device | manual on Quest 2 | Rotate works with real hands | Reported as working on the deployed site, 27 December | Passed | One tester (Samar); no per-step record |
| FR-10 remove | TC-10 | Unit | F:remove | Only the selected piece goes; nothing happens without a selection | As expected | Passed | — |
| FR-10 | TC-10 | System | S TC-10 (desktop, emulated VR), including Remove → Save → Open | The removed piece does not come back; button disabled without a selection | As expected | Passed | — |
| FR-10 | TC-10 | Device | manual on Quest 2 | Remove works with real hands | Reported as working on the deployed site, 27 December | Passed | One tester (Samar); no per-step record |
| FR-11 save | TC-11 | Unit, API | B:design-save.api, design-save.unit; F:design-save | Design and pieces stored in one transaction; invalid input stores nothing | As expected, including rollback | Passed | — |
| FR-11 | TC-11 | System | S TC-11 (desktop, emulated VR), XSS (design name) | Save from the panel and by pinch; blank name stores nothing | As expected | Passed | — |
| FR-11 | TC-11 | Device | manual on Quest 2 | Saving works with real hands | Reported as working on the deployed site, 27 December | Passed | One tester (Samar); no per-step record |
| FR-12 list and open | TC-12 | Unit, API | B:design-open.api, design-read.api, design-service.unit; F:design-list | Only own designs listed and read; others 404; a failed opening keeps the room | As expected | Passed | — |
| FR-12 | TC-12 | System | S TC-12 (desktop, emulated VR) | Empty and filled list; models, positions and rotations restored; another customer's design refused | As expected | Passed | The empty list is checked on desktop; in VR by F:design-list |
| FR-12 | TC-12 | Device | reload on Quest 2 | The layout is restored on the headset | — | Not Executed | Needs the headset |
| FR-13 update | TC-13 | Unit, API | B:design-update.api; F:design-update | Same ID, new content; a refused or failed update changes nothing; 401, 403, 404 | As expected, including a failure inside the transaction | Passed | — |
| FR-13 | TC-13 | System | S TC-13 (desktop, emulated VR) | Name, positions, rotations and pieces change; no copy; the same after reopening | As expected | Passed | In VR the name is kept (no keyboard) |
| FR-13 | TC-13 | Device | reload on Quest 2 | The update is restored on the headset | — | Not Executed | Needs the headset |
| FR-14 delete design | TC-14 | Unit, API | B:design-delete.api, database; F:design-delete | Items go with the design; others unchanged; 401, 403, 404 | As expected, also for simultaneous requests | Passed | — |
| FR-14 | TC-14 | System | S TC-14 (desktop, emulated VR) | Confirm and Cancel; a failed request keeps the design; the room stays; catalog unchanged | As expected | Passed | — |

### Business rules

| Rule | Type | Test file or scenario | Expected result | Actual result | Status |
|---|---|---|---|---|---|
| BR-01 roles at registration, unique email | API | B:register.api, concurrency.api, login.api | Always Customer; one account per normalized email; administrator from the seed | As expected | Passed |
| BR-02 role and ownership from the session | API, System | B:security.api "NT-02", "BR-02"; B:design-*.api; S BR-02, TC-12–14 | A client-named owner is ignored; other users' designs are unreachable for read, update and delete | As expected | Passed |
| BR-03 room and models | Unit | F:models; B:furniture-service.unit | 4.40 × 3.70 × 2.75 m, floor-centred models, heights under the ceiling | As expected in code | Passed |
| BR-03 physical scale | Device | manual | A known length matches a physical measurement | — | Not Executed |
| BR-04 pieces, yaw, walls, overlap | Unit, API | F:placement, rotate, geometry; B:database "yaw" | Own instance ID, 15° steps, inside the walls | As expected for every model and angle | Passed |
| BR-05 approved models and referenced entries | Unit, API | B:furniture-add/edit/delete.api, furniture-service.unit | Size from the model; a referenced entry is kept | As expected | Passed |
| BR-06 local until saved, atomic save and update, delete removes items | API, System | B:design-save.api, design-update.api, design-delete.api; S TC-11, TC-13, TC-14 | Committed as a whole or not at all; an empty design is allowed | As expected | Passed |
| BR-07 failures reported, last layout kept | Unit, System | F:design-list, design-update, design-delete, design-save; S BR-07, TC-12–14 | Error shown; the room and the stored design stay | As expected | Passed |

### Non-functional requirements

Targets are quoted from the SRS; none were added or changed.

| Requirement | Test case | Method | Expected result | Actual result | Status | Limitations |
|---|---|---|---|---|---|---|
| NFR-01 salted hashes, expired or invalid credentials rejected, no secrets in repository or logs | NT-01 | B:password.unit, security.api, jwt.unit, project-rules.unit | As the SRS says | scrypt hashes, different per account; 6 kinds of bad token all 401; no password, hash or token in application logs; no secret pattern in tracked files | Passed | Application logs only; pattern search |
| NFR-02 401, 403, 404 | NT-02 | B:security.api, design-*.api; S NT-02, TC-13, TC-14 | Without a token 401, wrong role 403, another owner's design 404 | As required on every route, including update and delete | Passed | — |
| NFR-03 19 of 20 reads within 2 s with 10 entries and 20 pieces, on the recorded demo network | NT-03 | S NT-03 | 19 of 20 within 2 s | Deployed site, 27 December 2026 02:11:55 UTC: 60 of 60 reads within 2 s; slowest 139.5 ms | Passed | The network used was not recorded |
| NFR-04 both students do all six actions on Quest 2 | NT-04 | manual on the headset | Both students succeed | Samar performed the six actions on Quest 2; Noor did not | Not Executed | Needs the second student |
| NFR-05 same IDs, positions, rotations; a rejected save changes nothing | NT-05 | S NT-05 (server restart and new client), TC-13; B:design-save.api, design-update.api | Identical layout | Identical after the server was stopped and started again and in a new client; rejected save and update leave the data unchanged | Passed | Desktop Chrome; not repeated on a headset |
| NFR-06 installed APK launches on Quest 2 without a PC or browser | NT-06 | install and run the release | As the SRS says | No APK. The WebXR client was tried on a Quest 2 instead (reported) | Blocked | The project is a WebXR web client. A recorded SRS change approved by the instructor is needed |
| NFR-07 separate layers | NT-07 | B:project-rules.unit; review | No forbidden imports between routes, services and repositories | No forbidden import | Passed | Checks imports only |
| NFR-07 core unit and integration suites pass in CI before merge | NT-07 | CI workflow | CI runs them | Lint, browser-code, server, system and Compose jobs passed on commit 10a4025 | Passed | GitHub Actions, 27 December 2026 |
| Section 2.5: the production system uses HTTPS | — | deployment | HTTPS | https://kayla-home-vr.onrender.com; HTTP is redirected to HTTPS | Passed | Render |

## Failures found and investigated

| Found | Cause | Action |
|---|---|---|
| First system run, 27 December: "TC-12 Open restores … rotations" failed | A wrong assumption of the test: the saved room had no rotated piece any more | The scenario now opens a design with known rotations (45° and 90°). Not an application defect |
| Before KVR-20 was merged: a slow "Open" could bring a just deleted design back into the room | Application defect in the delete change | Fixed in KVR-20, covered by F:design-delete |
| First Linux run, 27 December: four VR design-list scenarios failed (52 passed) | Without a graphics card the page drew about 5 frames a second, so the test's waits were too short. Not an application defect | The test draws fewer pixels on such computers and closes finished pages; 56 passed |
| Review of the existing tests, 27 December: some titles claimed more than was checked, two tests could pass or skip if "Remove" disappeared, and one lock test could pass without a lock wait | Weak tests, not application defects | Assertions added and the skip removed; nothing was weakened. All suites passed again |

To check that the new scenarios can fail, four defects were put into a temporary copy, one at a time (27 December).
Each was detected: "Cancel deletes the design" (3 scenarios failed), "Update makes a copy" (8 failed), "the saved
rotation is lost on open" (2 failed) and "delete ignores the owner" (2 failed).

## What the emulated headset does and does not show

`S` uses Meta IWER with hand input: entering and leaving VR, choosing from the VR menu, placing, moving,
rotating, removing, saving, opening, updating and deleting by pinch, grey buttons not acting on the room behind
them, and an untracked hand doing nothing. It does **not** show real hand tracking, comfort, scale or speed on a
Quest 2.

The only physical test so far (23 December 2026, `experiments/KVR-2-webxr-feasibility/`) was a separate
experiment with one cube and one tester. The deployed application was later tried on a Quest 2 by one student (reported, 27 December 2026); no per-step record was kept.

## Differences and gaps (nothing in the application was changed by these tests)

| Finding | Belongs to |
|---|---|
| Reopening and updating a design (FR-12, FR-13) and the physical scale have no recorded headset check | Students |
| NFR-04: one of the two students has performed the headset actions | Noor Essa |
| The SRS still describes Unity, an APK and Entity Framework; the project uses WebXR and Sequelize (affects NFR-06) | SRS change record in the final report |
| The SRS example error body is `{"code","message"}`; the API answers `{"error"}` | Team decision: change the SRS or the API |
| The SRS column type is `NUMERIC(8,3)`; the schema uses `NUMERIC(6,3)` (enough for a 4.40 m room) | SRS change record |
| After "Save design" in VR without a typed name, the name field on the desktop stays empty, so a desktop "Update design" asks for a name. No data is lost | Small usability point (KVR-19) |
