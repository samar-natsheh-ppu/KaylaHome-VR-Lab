import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { buildRoom, ROOM } from './room.js';
import { createRegistry, createFurniture } from './models.js';
import { session, onSessionChange } from './api.js';
import { mountAccount } from './auth-ui.js';
import { mountCatalog } from './catalog-ui.js';
import { mountDesignSave } from './design-save.js';
import { mountDesignList } from './design-list.js';
import { createLayoutOwner } from './layout-owner.js';
import { createLayout } from './layout.js';
import { createSelection } from './selection.js';
import { createInteraction } from './interaction.js';
import { createLayoutView } from './layout-view.js';
import { mountLayoutPanel } from './layout-ui.js';
import { pickTarget } from './picking.js';
import { createXrMenu } from './xr-menu.js';
import { createHandInput } from './xr-input.js';

// The planner: a signed-in customer picks furniture from the catalog, places it in the room (KVR-11), moves a
// placed piece (KVR-12), turns it (KVR-13) and removes it (KVR-14).

// Sign-in is mounted first, so it never waits for (or fails with) the 3D part.
mountAccount(document.getElementById('account'));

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

// Preview shown while no customer is signed in: one of each approved model, so the sizes can be checked by eye.
const showcase = new THREE.Group();
world.add(showcase);
// Standing in plausible places (x, z in room coordinates; yaw turns the front).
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
  showcase.add(furniture.object);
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
  showcase.add(marker);
}

// Desktop view: from above one corner, so the whole floor can be clicked beside the side panel.
// VR view: the headset is the camera.
const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.05, 50);
camera.position.set(2.6, 3.4, 2.4);
camera.lookAt(0.3, 0, -1.3);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

if ('xr' in navigator && (await navigator.xr.isSessionSupported('immersive-vr').catch(() => false))) {
  document.body.appendChild(VRButton.createButton(renderer, { optionalFeatures: ['local-floor', 'hand-tracking'] }));
}

// ---------- The customer's layout ----------
let catalogById = new Map(); // furnitureId -> catalog entry from the API
const entryOf = (furnitureId) => catalogById.get(furnitureId);
const nameOf = (furnitureId) => entryOf(furnitureId)?.name ?? 'Unknown furniture';

const selection = createSelection();
const layout = createLayout({ specFor: (id) => registry.spec(entryOf(id)?.modelKey), selection });
const interaction = createInteraction(layout);
const view = createLayoutView({ parent: world, registry, modelKeyFor: (id) => entryOf(id)?.modelKey });
const menu = createXrMenu();
scene.add(menu.group);

const layoutSection = document.getElementById('layout');
const panel = mountLayoutPanel(layoutSection, {
  onRotate: () => activate({ type: 'button', action: 'rotate' }),
  onRemove: () => activate({ type: 'button', action: 'remove' }),
});

// Messages appear in the line over the 3D view, which is always on screen, and on the menu in VR.
const info = document.getElementById('info');
function say(text, isError = false) {
  info.textContent = text;
  info.className = isError ? 'error' : '';
}

// OBSERVER PATTERN: independent observers of the selection (SRS 2.9): the highlight in the scene, the side
// panel, the name in the VR menu and the action buttons (Rotate and Remove).
selection.subscribe((itemId) => view.setSelected(itemId));
selection.subscribe((itemId) => panel.showSelected(itemId));
selection.subscribe((itemId) => {
  const item = layout.items().find((piece) => piece.itemId === itemId);
  menu.showSelected(item ? nameOf(item.furnitureId) : null);
});
selection.subscribe((itemId) => {
  panel.setCanRotate(itemId !== null);
  menu.setCanRotate(itemId !== null);
  panel.setCanRemove(itemId !== null);
  menu.setCanRemove(itemId !== null);
});

// The pieces and their positions. What is selected reaches the screen through the observers above.
function refresh() {
  // A room that is kept after an expired session is not drawn or listed until its owner is back (BR-07).
  const items = session.role === 'Customer' ? layout.items() : [];
  view.sync(items);
  panel.render(items, nameOf);
}

function activate(target) {
  if (session.role !== 'Customer') return;
  const result = interaction.activate(target);
  say(result.message, !result.ok);
  menu.setStatus(result.message);
  refresh();
}

mountCatalog(document.getElementById('catalog'), {
  registry,
  onPlace: (entry) => activate({ type: 'catalog', furnitureId: entry.furnitureId }),
  onLoad: (entries) => {
    catalogById = new Map(entries.map((entry) => [entry.furnitureId, entry]));
    menu.setButtons(entries
      .filter((entry) => registry.spec(entry.modelKey))
      .map((entry) => ({ label: entry.name, target: { type: 'catalog', furnitureId: entry.furnitureId } })));
    refresh();
  },
});

// ---------- Saving the room (KVR-17) ----------
const saver = mountDesignSave(document.getElementById('save'), {
  layout,
  menu,
  say,
  editRoot: document.getElementById('editing'),
  onUpdated: () => designs.reload(), // the list shows the new name and time
  onMissing: () => designs.reload(),
  onSaved(ids) {
    view.rename(ids);
    layout.adoptIds(ids);
    refresh();
    designs.reload(); // the new design appears in the list
  },
});

// ---------- Listing and opening saved designs (KVR-18) ----------
const designs = mountDesignList(document.getElementById('designs'), {
  layout,
  menu,
  say,
  knows: (furnitureId) => catalogById.has(furnitureId),
  onCatalog(entries) {
    catalogById = new Map(entries.map((entry) => [entry.furnitureId, entry]));
  },
  onDeleted: (designId) => saver.forget(designId), // the room stays; it is not that design any more (KVR-20)
  onOpened(design) {
    saver.setCurrent(design); // "Update design" now changes this design (KVR-19)
    interaction.reset(); // a piece picked from the catalog is not placed into the opened room
    view.sync([]); // every object of the old room goes, so nothing old can be seen or pointed at
    refresh();
  },
});

// ---------- Pointing: mouse on the desktop, hands in VR ----------
const scenePick = (raycaster) => pickTarget(raycaster, { menu: [...menu.buttons(), ...saver.vrButtons(), ...designs.vrButtons()], pieces: view.root, world });
const mouseRay = new THREE.Raycaster();
let lastClick = { time: -Infinity, x: 0, y: 0 };
renderer.domElement.addEventListener('pointerup', (event) => {
  if (event.button !== 0 || renderer.xr.isPresenting) return;
  // The second click of a double click is ignored: it would move the piece that the first one just selected.
  const repeated = event.timeStamp - lastClick.time < 400 && Math.hypot(event.clientX - lastClick.x, event.clientY - lastClick.y) < 8;
  lastClick = { time: event.timeStamp, x: event.clientX, y: event.clientY };
  if (repeated) return;
  const pointer = new THREE.Vector2((event.clientX / window.innerWidth) * 2 - 1, -(event.clientY / window.innerHeight) * 2 + 1);
  mouseRay.setFromCamera(pointer, camera);
  activate(scenePick(mouseRay));
});
const handInput = createHandInput({
  renderer,
  scene,
  onSelect(raycaster) {
    const target = scenePick(raycaster);
    if (target?.action === 'save') return saver.saveFromVR();
    if (target?.action === 'update') return saver.updateFromVR();
    if (designs.handle(target)) return undefined;
    return activate(target);
  },
});
renderer.xr.addEventListener('sessionstart', () => { menu.group.visible = session.role === 'Customer'; });
renderer.xr.addEventListener('sessionend', () => { menu.group.visible = false; });

// A layout belongs to one customer: signing out clears it, so the next person who signs in on this page
// never sees it. When the session only expired, it is hidden and kept for the same customer (BR-07).
const keepOrDiscard = createLayoutOwner(() => {
  layout.clear();
  saver.clearName();
});
function showSession(_session, { expired = false } = {}) {
  const customer = session.role === 'Customer';
  keepOrDiscard(session, { expired });
  if (!customer) {
    layout.select(null); // the name of a selected piece must not stay on the VR menu
    interaction.reset();
    menu.setStatus(expired ? 'Session expired: sign in again' : 'Point and pinch');
  }
  showcase.visible = !customer;
  layoutSection.hidden = !customer;
  menu.group.visible = (customer || expired) && renderer.xr.isPresenting; // in VR the expiry is shown on the menu
  if (expired) {
    say(layout.items().length
      ? 'Your session expired. Sign in again with the same account to get your room back.'
      : 'Your session expired. Sign in again.', true);
  } else if (customer && layout.items().length) say('Your room is back. It is not saved yet.');
  else {
    say(`Room ${ROOM.width} × ${ROOM.depth} × ${ROOM.height} m · `
      + (customer ? 'press Place, then click the floor; click a piece to move it' : 'preview only: sign in as a customer to design'));
  }
  refresh();
}
onSessionChange(showSession);
showSession();

renderer.setAnimationLoop(() => {
  if (renderer.xr.isPresenting) handInput.update();
  renderer.render(scene, camera);
});
