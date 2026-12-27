// Draws the layout: one 3D object per placed piece, kept in step with the layout data.
import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three';
import { createFurniture } from './models.js';

// A red wire box for a piece whose model this client does not know (BR-07).
function unavailableBox() {
  const group = new Group();
  const box = new Mesh(new BoxGeometry(0.4, 0.4, 0.4), new MeshBasicMaterial({ color: 0xcc3344, wireframe: true }));
  box.position.y = 0.2;
  group.add(box);
  return group;
}

// The selected piece is tinted and see-through, so the user knows which one moves and can point behind it.
const SELECTED_TINT = 0xb36b00;
function paint(object, selected) {
  object.traverse(({ material }) => {
    if (!material) return;
    material.userData.tint ??= material.emissive?.getHex(); // the lamp shade glows a little by itself
    material.emissive?.setHex(selected ? SELECTED_TINT : material.userData.tint);
    material.opacity = selected ? 0.6 : 1;
    material.transparent = selected;
    material.needsUpdate = true;
  });
}

// Frees the graphics memory of a piece that left the layout. Every piece is built with its own shapes and
// materials (models.js), so nothing that another piece uses is freed.
function dispose(object) {
  object.traverse(({ geometry, material }) => {
    geometry?.dispose();
    material?.dispose();
  });
}

export function createLayoutView({ parent, registry, modelKeyFor }) {
  const root = new Group();
  root.name = 'layout';
  const objects = new Map(); // itemId -> 3D object
  let selectedId = null;
  parent.add(root);

  function create(item) {
    const furniture = createFurniture(registry, modelKeyFor(item.furnitureId));
    const object = furniture.available ? furniture.object : unavailableBox();
    object.userData.itemId = item.itemId;
    root.add(object);
    return object;
  }

  return {
    root,

    // A selection observer: paints the selected piece and gives every other piece its own look again.
    setSelected(itemId) {
      selectedId = itemId;
      for (const [id, object] of objects) paint(object, id === selectedId);
    },

    // The same pieces got new IDs (after a save): their objects on screen are kept.
    rename(ids) {
      for (const [from, to] of ids) {
        const object = objects.get(from);
        if (!object) continue;
        objects.delete(from);
        objects.set(to, object);
        object.userData.itemId = to;
      }
      if (ids.has(selectedId)) selectedId = ids.get(selectedId);
    },

    sync(items) {
      const wanted = new Set(items.map((item) => item.itemId));
      for (const [itemId, object] of objects) {
        if (!wanted.has(itemId)) {
          root.remove(object);
          dispose(object);
          objects.delete(itemId);
        }
      }
      for (const item of items) {
        if (!objects.has(item.itemId)) objects.set(item.itemId, create(item));
        const object = objects.get(item.itemId);
        object.position.set(item.posX, 0, item.posZ);
        object.rotation.y = (item.yawDeg * Math.PI) / 180;
        paint(object, item.itemId === selectedId);
      }
    },
  };
}
