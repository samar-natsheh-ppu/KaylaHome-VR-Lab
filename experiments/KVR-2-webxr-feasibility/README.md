# KVR-2 - WebXR hand-tracking feasibility experiment

A small, independent technical experiment for Jira KVR-2 [P-15]. **It is not part of the application.**
Question: can bare tracked hands on a Meta Quest 2 browser open an immersive session, select an object and rotate it?

One room, one cube, one `ROTATE +15` button. No login, database or catalog.

## Result (headset, 23 Dec 2026)
Immersive session opened; the cube was selected by pinch and rotated in 15-degree steps (right hand, one tester).
Details, limits and evidence are attached to KVR-2.

## Setup
Needs Node.js 24. The automated browser test also needs Google Chrome.

    npm ci

## Run

    npm test            # 6 unit tests: rotation rule (3), server (3)
    npm run test:e2e    # 16 checks in an emulated Quest 2 (Meta IWER) - not headset evidence
    npm start           # serves http://127.0.0.1:8443 ; the console prints the address

## On a real headset
WebXR needs HTTPS (or localhost). The headset session used a temporary Cloudflare quick tunnel:

1. Download `cloudflared` for Windows from Cloudflare's official releases and save it as `tools/cloudflared.exe`
   (not committed; the repository ignores it).
2. `npm run headset`, then open the printed address in the Quest browser and press **ENTER VR**.
3. Stop with Ctrl+C. While it runs, anyone who has the address can open the trial page.
4. `npm run summary` reads `logs/device-events.jsonl` (not committed). Only real sessions write there:
   the automated tests use their own temporary folder (environment variable `P15_LOG_FILE`).

`npm run test:tunnel` checks the public address automatically; it also opens a temporary public tunnel.

## Changes after the headset test (24 Dec 2026)
`public/` is byte-identical to the version used on the headset. Changed afterwards, not re-tried on the headset:
- `server.js`: a malformed address now gets `400` instead of crashing the server.
- `test/e2e/run.mjs`, `test/e2e/tunnel-check.mjs`: test events go to a temporary folder. Before, `run.mjs`
  renamed the headset log while running and `tunnel-check.mjs` deleted it.
- `test/unit/server.test.js`: new regression tests.

## Limitations
- Feasibility only: no physics, no persistence, no performance measurement.
- The finger-distance fallback is simple (one threshold, no hysteresis) and triggers on incidental finger contact.
- Tracking loss is not recorded as its own event on the real headset.

## AI assistance
The code and tests were written with AI assistance. The headset actions were performed and observed by the task owner.
