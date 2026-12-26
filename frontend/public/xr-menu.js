// Buttons inside the VR scene. HTML is not visible in an immersive session, so these are flat 3D panels.
import { CanvasTexture, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three';

function textPlane(width, height, background) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * 1500); // the same letter size on every panel
  canvas.height = Math.round(height * 1500);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace; // otherwise the colours look pale and the text is hard to read
  const mesh = new Mesh(new PlaneGeometry(width, height), new MeshBasicMaterial({ map: texture }));
  mesh.userData.write = (text, { fill = background, color = '#ffffff' } = {}) => {
    const g = canvas.getContext('2d');
    g.fillStyle = fill;
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.fillStyle = color;
    g.font = 'bold 40px sans-serif';
    g.textBaseline = 'middle';
    g.fillText(text, 20, canvas.height / 2, canvas.width - 40);
    texture.needsUpdate = true;
  };
  return mesh;
}

export function createXrMenu() {
  const group = new Group();
  group.position.set(1.1, 1.45, -0.9); // to the right of the user, turned towards them
  group.rotation.y = -0.7;
  group.visible = false;
  const status = textPlane(0.7, 0.09, '#10121a');
  status.position.y = 0.12;
  status.userData.write('Point and pinch');
  group.add(status);
  // Rotate is an explicit button above the selected name. It stays in place when it cannot be used, shown in grey, so
  // that pinching it never reaches the floor behind it.
  const rotate = textPlane(0.34, 0.085, '#35507a');
  rotate.position.set(-0.18, 0.31, 0);
  rotate.userData.target = { type: 'button', action: 'rotate' };
  const setCanRotate = (can) => rotate.userData.write('Rotate 15°', can ? {} : { fill: '#3a3d45', color: '#8b8f98' });
  setCanRotate(false);
  group.add(rotate);
  // Remove sits above Rotate and behaves the same way: always there, grey without a selection.
  const remove = textPlane(0.34, 0.085, '#7d3b45');
  remove.position.set(-0.18, 0.405, 0);
  remove.userData.target = { type: 'button', action: 'remove' };
  const setCanRemove = (can) => remove.userData.write('Remove', can ? {} : { fill: '#3a3d45', color: '#8b8f98' });
  setCanRemove(false);
  group.add(remove);
  // The side panel cannot be seen in the headset, so the selected piece is named here too.
  const selected = textPlane(0.7, 0.09, '#10121a');
  selected.position.y = 0.215;
  group.add(selected);
  const showSelected = (name) => selected.userData.write(`Selected: ${name ?? 'nothing'}`);
  showSelected(null);
  let buttons = [];

  return {
    group,
    buttons: () => (group.visible ? [rotate, remove, ...buttons] : []),
    setCanRotate,
    setCanRemove,
    setStatus: (text) => status.userData.write(text),
    showSelected,

    // entries: [{ label, target }]
    setButtons(entries) {
      for (const button of buttons) {
        group.remove(button);
        button.geometry.dispose();
        button.material.map.dispose();
        button.material.dispose();
      }
      buttons = entries.map(({ label, target }, i) => {
        const button = textPlane(0.34, 0.085, '#35507a');
        const column = Math.floor(i / 8); // at most 8 buttons in a column
        button.position.set(-0.18 + column * 0.36, -(i % 8) * 0.095, 0);
        button.userData.target = target;
        button.userData.write(label);
        group.add(button);
        return button;
      });
    },
  };
}

// For buttons that belong to another part of the page (Save, design-save.js).
export { textPlane };
