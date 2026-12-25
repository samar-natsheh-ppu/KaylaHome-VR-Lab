# Frontend

- **VR client:** a Three.js scene of the fixed living room, run in the Quest 2 browser through WebXR with bare-hand input. Point and pinch to select; in-scene buttons rotate, remove and save.
- **Admin page:** plain HTML, CSS and JavaScript for catalog management (planned).
- **Models:** five original furniture models built from Three.js primitives, with sizes in `shared/approved-models.json`.

The client talks to the backend only through the REST API. Layout changes stay in memory until the customer saves.

## Status (KHVR-6)

Done: the room shell (4.40 x 3.70 x 2.75 m, origin at the floor centre) and the five models, shown on a desktop page, with tests for every size, the room surfaces and the dev server.
Not done and not verified: hand tracking and placing furniture by hand (KHVR-11 to 14), and any test on a real headset (KHVR-2). The page offers an "Enter VR" button when the browser supports it; that path has not been tried on a device.

## Run

```
cd frontend
npm install
npm start      # http://127.0.0.1:8080/
npm test       # Node.js test runner
```
