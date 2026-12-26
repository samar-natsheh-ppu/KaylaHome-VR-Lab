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

export function createLayoutView({ parent, registry, modelKeyFor }) {
  const root = new Group();
  root.name = 'layout';
  const objects = new Map(); // itemId -> 3D object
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

    sync(items) {
      const wanted = new Set(items.map((item) => item.itemId));
      for (const [itemId, object] of objects) {
        if (!wanted.has(itemId)) {
          root.remove(object);
          objects.delete(itemId);
        }
      }
      for (const item of items) {
        if (!objects.has(item.itemId)) objects.set(item.itemId, create(item));
        const object = objects.get(item.itemId);
        object.position.set(item.posX, 0, item.posZ);
        object.rotation.y = (item.yawDeg * Math.PI) / 180;
      }
    },
  };
}
