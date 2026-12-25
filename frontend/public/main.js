import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { buildRoom, ROOM } from './room.js';
import { createRegistry, createFurniture } from './models.js';

// KHVR-6: the room shell. It shows the fixed room and one of each approved model so the sizes can be checked by eye.
// Placing, moving and rotating by hand (KHVR-11 to KHVR-14) come later.

const catalog = await (await fetch('/shared/approved-models.json')).json();
const registry = createRegistry(catalog.models);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x20232b);
scene.add(new THREE.HemisphereLight(0xffffff, 0x666677, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.1);
sun.position.set(1.5, 3, 2);
scene.add(sun);

// The VR user starts at the middle of the tracking space. Moving the whole room back by 1.2 m means the
// user starts at room position z = +1.2, in front of the coffee table instead of inside it.
const world = new THREE.Group();
world.position.z = -1.2;
scene.add(world);
world.add(buildRoom());

// One of each approved model, standing in plausible places (x, z in room coordinates; yaw turns the front).
const SHOWCASE = [
  { key: 'sofa_01', x: 0, z: -1.35, yaw: 0 },
  { key: 'coffee_table_01', x: 0, z: -0.25, yaw: 0 },
  { key: 'tv_unit_01', x: 0, z: 1.6, yaw: Math.PI },
  { key: 'armchair_01', x: 1.6, z: -0.3, yaw: -Math.PI / 2 },
  { key: 'floor_lamp_01', x: -1.9, z: -1.55, yaw: 0 },
];
for (const item of SHOWCASE) {
  const furniture = createFurniture(registry, item.key);
  furniture.object.position.set(item.x, 0, item.z);
  furniture.object.rotation.y = item.yaw;
  world.add(furniture.object);
}

// An unknown key must show as unavailable, never crash or draw a guess.
function unavailableMarker(key) {
  const group = new THREE.Group();
  const box = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 0.4, 0.4),
    new THREE.MeshBasicMaterial({ color: 0xcc3344, wireframe: true }));
  box.position.y = 0.2;
  group.add(box);
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 128;
  const g = canvas.getContext('2d');
  g.fillStyle = '#ffffff'; g.font = 'bold 40px sans-serif';
  g.fillText('UNAVAILABLE', 16, 52); g.font = '32px sans-serif'; g.fillText(key, 16, 100);
  const label = new THREE.Mesh(
    new THREE.PlaneGeometry(0.8, 0.2),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true }));
  label.position.set(0, 0.65, 0);
  group.add(label);
  return group;
}
const unknown = createFurniture(registry, 'sideboard_99');
if (!unknown.available) {
  const marker = unavailableMarker(unknown.key);
  marker.position.set(1.7, 0, 1.2);
  world.add(marker);
}

// Desktop view: from just outside one corner. VR view: the headset is the camera.
const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.05, 50);
camera.position.set(2.6, 2.2, 2.9);
camera.lookAt(0, 0.7, -0.2);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

if ('xr' in navigator && (await navigator.xr.isSessionSupported('immersive-vr').catch(() => false))) {
  document.body.appendChild(VRButton.createButton(renderer, { optionalFeatures: ['local-floor', 'hand-tracking'] }));
}

const info = document.getElementById('info');
info.textContent = `Room ${ROOM.width} × ${ROOM.depth} × ${ROOM.height} m · ${registry.keys().length} approved models · 1 unknown key shown as unavailable`;

window.__shell = { scene, world, registry, ROOM };
renderer.setAnimationLoop(() => renderer.render(scene, camera));
