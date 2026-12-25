import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { XRHandModelFactory } from 'three/addons/webxr/XRHandModelFactory.js';
import { createModel, selectCube, pressRotate, ROTATION_STEP_DEG } from './rotation.js';

const params = new URLSearchParams(location.search);
const logToken = params.get('t'); // lets the page send its event trace to the local server
const PINCH_METERS = 0.02;        // fallback pinch: thumb tip and index tip closer than 2 cm
const FALLBACK_WAIT_MS = 250;     // wait for the system "select" event before using the fallback

// ---------- Event trace (no hand coordinates, no personal data) ----------
const events = [];
let selectEvents = 0;
let handSelectEvents = 0;
let fallbackSelects = 0;
let lastEvent = 'waiting';

function trace(type, detail = {}) {
  const entry = { at: new Date().toISOString(), type, ...detail };
  events.push(entry);
  lastEvent = type + (detail.hand ? ` (${detail.hand})` : '');
  if (logToken) {
    fetch(`/log?t=${encodeURIComponent(logToken)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entry), keepalive: true,
    }).catch(() => {});
  }
  drawPanel();
}

// ---------- Scene: a room, one cube, one Rotate button ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
document.body.appendChild(renderer.domElement);
renderer.domElement.style.display = 'none'; // the page text stays visible outside VR

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x20232b);
scene.add(new THREE.HemisphereLight(0xffffff, 0x555566, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.2);
sun.position.set(1, 3, 2);
scene.add(sun);

const ROOM = { width: 4.4, depth: 3.7, height: 2.75 };
const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(ROOM.width, ROOM.depth),
  new THREE.MeshStandardMaterial({ color: 0x6b5a48 }));
floor.rotation.x = -Math.PI / 2;
scene.add(floor);
const walls = new THREE.Mesh(
  new THREE.BoxGeometry(ROOM.width, ROOM.height, ROOM.depth),
  new THREE.MeshStandardMaterial({ color: 0xcfc8bc, side: THREE.BackSide }));
// 1 cm lower, so the box's bottom face is not in the same plane as the floor (that flickered on the Quest 2).
walls.position.y = ROOM.height / 2 - 0.01;
scene.add(walls);

const CUBE_IDLE = new THREE.Color(0x8c8c99);
const CUBE_HOVER = new THREE.Color(0x4a90e2);
const CUBE_SELECTED = new THREE.Color(0xff9a1f);
const cube = new THREE.Mesh(
  new THREE.BoxGeometry(0.3, 0.3, 0.3),
  new THREE.MeshStandardMaterial({ color: CUBE_IDLE }));
cube.position.set(0, 1.0, -1.2);
cube.userData.role = 'cube';
// A blue stripe on the front face makes a 15 degree turn easy to see.
const stripe = new THREE.Mesh(
  new THREE.BoxGeometry(0.2, 0.06, 0.02),
  new THREE.MeshStandardMaterial({ color: 0x1030c0 }));
stripe.position.set(0, 0, 0.151);
cube.add(stripe);
scene.add(cube);

const BUTTON_OFF = new THREE.Color(0x444444);
const BUTTON_ON = new THREE.Color(0x1faa4a);
const BUTTON_HOVER = new THREE.Color(0x7be09b);
const button = new THREE.Mesh(
  new THREE.BoxGeometry(0.34, 0.14, 0.04),
  new THREE.MeshStandardMaterial({ color: BUTTON_OFF }));
button.position.set(0.55, 1.0, -0.95);
button.rotation.y = -0.45; // faces the player
button.userData.role = 'rotate';
button.add(textPlane('ROTATE +15', 0.3, 0.1, 40, 0.0201));
scene.add(button);

const panel = textPlane('', 1.3, 0.8, 40, 0, true);
panel.position.set(0, 1.75, -1.7);
scene.add(panel);

function textPlane(text, w, h, px, z, isPanel = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = Math.round(512 * h / w);
  const texture = new THREE.CanvasTexture(canvas);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true }));
  mesh.position.z = z;
  mesh.userData = { canvas, texture, px, text, isPanel };
  paintText(mesh, text);
  return mesh;
}

function paintText(mesh, text) {
  const { canvas, texture, px } = mesh.userData;
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, canvas.width, canvas.height);
  const isPanel = mesh.userData.isPanel;
  if (isPanel) { g.fillStyle = 'rgba(10,12,18,0.85)'; g.fillRect(0, 0, canvas.width, canvas.height); }
  g.fillStyle = '#ffffff'; g.font = `bold ${isPanel ? 26 : px}px sans-serif`;
  g.textBaseline = 'top';
  text.split('\n').forEach((line, i) => g.fillText(line, isPanel ? 16 : 40, isPanel ? 14 + i * 34 : 40));
  texture.needsUpdate = true;
}

// ---------- Application state ----------
const model = createModel();
const inputs = new Map(); // XRInputSource -> description

function refreshVisuals() {
  cube.material.color.copy(model.selected ? CUBE_SELECTED : CUBE_IDLE);
  cube.rotation.y = THREE.MathUtils.degToRad(model.yaw);
  button.material.color.copy(model.selected ? BUTTON_ON : BUTTON_OFF);
  drawPanel();
}

function drawPanel() {
  const kinds = [...inputs.values()];
  paintText(panel, [
    'P-15 WebXR hand trial',
    `Session: ${renderer.xr.isPresenting ? 'immersive VR' : 'not in VR'}`,
    `Inputs: ${kinds.length ? kinds.join(', ') : 'none yet'}`,
    `Cube: ${model.selected ? 'SELECTED' : 'not selected'}   Yaw: ${model.yaw} deg`,
    `Rotations: ${model.rotations}   Selects: ${selectEvents} (hand ${handSelectEvents}, fallback ${fallbackSelects})`,
    `Last: ${lastEvent}`,
  ].join('\n'));
}

// ---------- Hands and rays ----------
const handFactory = new XRHandModelFactory();
const raycaster = new THREE.Raycaster();
const targets = [cube, button];
const rays = [];
const lastSelectAt = { left: 0, right: 0, none: 0 };
const pinching = [false, false];

for (let i = 0; i < 2; i++) {
  const hand = renderer.xr.getHand(i);
  hand.add(handFactory.createHandModel(hand, 'spheres'));
  scene.add(hand);

  const controller = renderer.xr.getController(i); // the aim ray: for a hand, the system's pointing pose
  const line = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]),
    new THREE.LineBasicMaterial({ color: 0xffffff }));
  line.name = 'ray'; line.scale.z = 3;
  controller.add(line);
  scene.add(controller);
  rays.push({ controller, line, hand });

  controller.addEventListener('connected', (e) => {
    const src = e.data;
    const kind = src.hand ? 'hand' : 'controller';
    inputs.set(src, `${kind}:${src.handedness}`);
    rays[i].handedness = src.handedness;
    trace('input_connected', { kind, hand: src.handedness, profiles: [...src.profiles].slice(0, 3) });
  });
  controller.addEventListener('disconnected', (e) => {
    inputs.delete(e.data);
    trace('input_disconnected', { hand: e.data.handedness });
  });
  controller.addEventListener('selectstart', (e) => {
    const src = e.data;
    selectEvents++;
    if (src.hand) handSelectEvents++;
    lastSelectAt[src.handedness] = performance.now();
    activate(rays[i], src.hand ? 'hand' : 'controller', src.handedness, 'system-select');
  });
}

function pointedTarget(ray) {
  raycaster.setFromXRController(ray.controller);
  const hit = raycaster.intersectObjects(targets, false)[0];
  return hit ? hit : null;
}

function activate(ray, kind, handedness, source) {
  if (!ray.controller.visible) { trace('ignored_tracking_lost', { hand: handedness }); return; }
  const hit = pointedTarget(ray);
  if (!hit) { trace('pinch_no_target', { hand: handedness, kind, source }); return; }
  if (hit.object.userData.role === 'cube') {
    selectCube(model);
    trace('cube_selected', { hand: handedness, kind, source });
  } else {
    const result = pressRotate(model);
    trace(result.ok ? 'cube_rotated' : 'rotate_refused', { hand: handedness, kind, source, yaw: model.yaw, reason: result.reason });
  }
  refreshVisuals();
}

// Fallback: if the headset reports a pinch only as finger positions, not as a "select" event.
function checkJointPinch() {
  rays.forEach((ray, i) => {
    const thumb = ray.hand.joints?.['thumb-tip'];
    const index = ray.hand.joints?.['index-finger-tip'];
    if (!thumb || !index || !ray.controller.visible) { pinching[i] = false; return; }
    const close = thumb.position.distanceTo(index.position) < PINCH_METERS;
    if (close && !pinching[i]) {
      const handedness = ray.handedness ?? 'none';
      const startedAt = performance.now();
      setTimeout(() => {
        if (lastSelectAt[handedness] < startedAt - 400) { fallbackSelects++; activate(ray, 'hand', handedness, 'joint-pinch-fallback'); }
      }, FALLBACK_WAIT_MS);
      trace('joint_pinch_start', { hand: handedness });
    }
    pinching[i] = close;
  });
}

function updateRays() {
  const hover = new Set();
  rays.forEach((ray) => {
    ray.line.visible = ray.controller.visible;
    if (!ray.controller.visible) return;
    const hit = pointedTarget(ray);
    ray.line.scale.z = hit ? hit.distance : 3;
    if (hit) hover.add(hit.object.userData.role);
  });
  if (!model.selected) cube.material.color.copy(hover.has('cube') ? CUBE_HOVER : CUBE_IDLE);
  if (model.selected) button.material.color.copy(hover.has('rotate') ? BUTTON_HOVER : BUTTON_ON);
}

// ---------- Session and loop ----------
renderer.xr.addEventListener('sessionstart', () => {
  const session = renderer.xr.getSession();
  trace('session_start', { mode: 'immersive-vr', features: session.enabledFeatures ? [...session.enabledFeatures] : 'unknown' });
  refreshVisuals();
});
renderer.xr.addEventListener('sessionend', () => { trace('session_end'); refreshVisuals(); });

renderer.setAnimationLoop(() => {
  if (renderer.xr.isPresenting) { checkJointPinch(); updateRays(); }
  renderer.render(scene, camera);
});
const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 50);
camera.position.set(0, 1.6, 0);

// ---------- Page diagnostics and the Enter VR button ----------
async function describeBrowser() {
  const lines = [
    `Secure context (https or localhost): ${window.isSecureContext}`,
    `Address scheme: ${location.protocol}//${location.hostname}`,
    `navigator.xr present: ${'xr' in navigator}`,
  ];
  let supported = false;
  if ('xr' in navigator) {
    try { supported = await navigator.xr.isSessionSupported('immersive-vr'); } catch (e) { lines.push(`isSessionSupported error: ${e.name}`); }
  }
  lines.push(`immersive-vr supported: ${supported}`);
  lines.push(`Browser: ${navigator.userAgent}`);
  document.getElementById('diag').textContent = lines.join('\n');
  trace('page_diagnostics', { secure: window.isSecureContext, xr: 'xr' in navigator, immersiveVr: supported, ua: navigator.userAgent });
  if (supported) {
    document.getElementById('vr-slot').appendChild(VRButton.createButton(renderer, {
      optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'],
    }));
  } else {
    document.getElementById('vr-slot').textContent = 'Immersive VR is not available in this browser.';
  }
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

window.__p15 = { model, events, inputs, ROTATION_STEP_DEG, scene, cube, button, rays, camera, renderer };
refreshVisuals();
describeBrowser();
