# Frontend (planned, no code yet)

- **VR client:** a Three.js scene of the fixed living room, run in the Quest 2 browser through WebXR with bare-hand input. Point and pinch to select; in-scene buttons rotate, remove and save.
- **Admin page:** plain HTML, CSS and JavaScript for catalog management.
- **Models:** a small allowlist of original or verified redistributable models with known dimensions.

The client talks to the backend only through the REST API. Layout changes stay in memory until the customer saves.
