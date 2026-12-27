# Kayla Home VR — REST API

Base address: `http://localhost:3000` (Docker Compose) or `https://kayla-home-vr.onrender.com` (production).
Requests and responses are JSON. A Postman collection with valid and invalid requests for every route is in
[`postman/`](../postman).

## Authentication and roles

Protected routes need the header `Authorization: Bearer <accessToken>`. A token lasts 1800 seconds by default.
There are two roles. A **Customer** registers through the API; the **Administrator** is created at start-up from the
server's private `ADMIN_EMAIL` and `ADMIN_PASSWORD` settings.

## Routes

| Method and route | Who | Success | Errors |
|---|---|---|---|
| `GET /api/health` | anyone | 200 | 503 |
| `POST /api/auth/register` | anyone | 201 | 400, 409, 429 |
| `POST /api/auth/login` | anyone | 200 | 400, 401, 429 |
| `GET /api/furniture` | Customer, Administrator | 200 | 401 |
| `POST /api/furniture` | Administrator | 201 | 400, 401, 403 |
| `PUT /api/furniture/{id}` | Administrator | 200 | 400, 401, 403, 404, 409 |
| `DELETE /api/furniture/{id}` | Administrator | 204 | 401, 403, 404, 409 |
| `GET /api/designs` | Customer | 200 | 401, 403 |
| `POST /api/designs` | Customer | 201 | 400, 401, 403, 409 |
| `GET /api/designs/{id}` | Customer (own design) | 200 | 401, 403, 404 |
| `PUT /api/designs/{id}` | Customer (own design) | 200 | 400, 401, 403, 404, 409 |
| `DELETE /api/designs/{id}` | Customer (own design) | 204 | 401, 403, 404 |

## Errors

Every error has the same form, for example:

```json
{ "error": "item 1: it would go through a wall" }
```

| Status | Meaning |
|---|---|
| 400 | a value is missing or not valid; nothing is stored |
| 401 | no token, or a token that is wrong or expired; for sign-in, a wrong e-mail or password |
| 403 | the role may not do this |
| 404 | not found. Another customer's design gives the same answer as a missing one |
| 409 | a conflict: e-mail already registered, or a catalog entry that a saved design uses |
| 429 | too many failed sign-ins or registrations; try again later |
| 500 | unexpected server error; no details are sent |

## Accounts

`POST /api/auth/register` — body `{ "email": "...", "password": "..." }`. The password has 12 to 128 characters.
Answer: `{ "userId", "email", "role": "Customer" }`. A role sent by the client is ignored.

`POST /api/auth/login` — same body. Answer: `{ "accessToken", "expiresIn", "role" }`.

## Catalog

An entry: `{ "furnitureId", "name", "category", "modelKey", "widthM", "depthM", "heightM" }`. Sizes are in metres.

`POST` and `PUT` take `{ "name", "category", "modelKey" }`. `name` has at most 100 characters, `category` at most 50.
`modelKey` is one of the approved models; the server copies their sizes and ignores sizes sent by the client.

| modelKey | Width × depth × height (m) |
|---|---|
| `sofa_01` | 2.00 × 0.90 × 0.85 |
| `armchair_01` | 0.85 × 0.85 × 0.90 |
| `coffee_table_01` | 1.10 × 0.60 × 0.45 |
| `tv_unit_01` | 1.60 × 0.40 × 0.50 |
| `floor_lamp_01` | 0.35 × 0.35 × 1.60 |

An entry used in a saved design cannot be deleted, and its model cannot change (409). Its name can.

## Designs

`GET /api/designs` answers `[ { "designId", "name", "updatedAt" } ]`, only the caller's designs.

`GET /api/designs/{id}` answers `{ "designId", "name", "createdAt", "updatedAt", "items": [ ... ] }`.

`POST` and `PUT` take the whole design. `PUT` replaces the name and all pieces under the same ID.

```json
{
  "name": "My living room",
  "items": [
    { "itemId": "d55de266-92e2-4ff5-a08f-204b0254376a",
      "furnitureId": "267337cf-800e-44e4-91be-6d55c034f016",
      "posX": 0, "posZ": -1, "yawDeg": 0 }
  ]
}
```

- `name`: required, at most 100 characters.
- `items`: may be empty. `itemId` is a UUID chosen by the client, used once in the design.
- The room is 4.40 m wide (`posX`) and 3.70 m deep (`posZ`), with the origin at the floor centre.
- `yawDeg`: 0 to 345 in steps of 15. The turned footprint must stay inside the walls. Pieces may overlap.
- The owner is taken from the token, never from the body. One invalid piece means nothing is stored.
