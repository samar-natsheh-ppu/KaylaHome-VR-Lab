// Hand input for the headset. The pinch handling follows the KVR-2 feasibility trial.
import { BufferGeometry, Line, LineBasicMaterial, Raycaster, Vector3 } from 'three';
import { XRHandModelFactory } from 'three/addons/webxr/XRHandModelFactory.js';
import { createPinch } from './pinch.js';

export function createHandInput({ renderer, scene, onSelect }) {
  const factory = new XRHandModelFactory();
  const raycaster = new Raycaster();
  const headset = {}; // shared by both hands, see pinch.js
  const hands = [0, 1].map((i) => {
    const hand = renderer.xr.getHand(i);
    hand.add(factory.createHandModel(hand, 'spheres'));
    const aim = renderer.xr.getController(i); // for a tracked hand: the system's pointing ray
    const line = new Line(
      new BufferGeometry().setFromPoints([new Vector3(), new Vector3(0, 0, -1)]),
      new LineBasicMaterial({ color: 0xffffff }));
    line.scale.z = 3;
    aim.add(line);
    scene.add(hand, aim);
    const pinch = createPinch({ headset, onSelect: () => select(aim) });
    aim.addEventListener('connected', (event) => {
      if (event.data.hand) pinch.connected(event.data.profiles ?? []);
    });
    // Also what happens when the XR session ends.
    aim.addEventListener('disconnected', () => pinch.cancel());
    aim.addEventListener('selectstart', () => pinch.system());
    return { hand, aim, line, pinch };
  });

  function select(aim) {
    if (!aim.visible) return; // tracking lost: do nothing
    raycaster.setFromXRController(aim);
    onSelect(raycaster);
  }

  // Call once per frame. Fallback for browsers that report finger joints but no "select" event.
  function update() {
    for (const { hand, aim, line, pinch } of hands) {
      line.visible = aim.visible;
      const thumb = hand.joints?.['thumb-tip'];
      const index = hand.joints?.['index-finger-tip'];
      const tracked = aim.visible && thumb && index;
      pinch.joints(tracked ? thumb.position.distanceTo(index.position) : null);
    }
  }

  return { update };
}
