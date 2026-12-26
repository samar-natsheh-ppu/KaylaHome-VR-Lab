// The wiring around pinch.js, with plain Three.js objects in place of the headset's hands.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { Group, Scene, Vector3 } from 'three';
import { createHandInput } from '../public/xr-input.js';

test('after a disconnect (tracking lost or session ended) a waiting pinch does nothing', async () => {
  const hands = [new Group(), new Group()];
  const aims = [new Group(), new Group()];
  const renderer = { xr: { getHand: (i) => hands[i], getController: (i) => aims[i] } };
  let selected = 0;
  const input = createHandInput({ renderer, scene: new Scene(), onSelect: () => selected++ });
  const tips = (gap) => ({
    'thumb-tip': { position: new Vector3() },
    'index-finger-tip': { position: new Vector3(gap, 0, 0) },
  });
  const connect = () =>
    aims[0].dispatchEvent({ type: 'connected', data: { handedness: 'left', hand: {}, profiles: ['generic-hand'] } });

  connect();
  hands[0].joints = tips(0.01);
  input.update();
  aims[0].dispatchEvent({ type: 'disconnected' });
  connect(); // the next session, before the old timer fires
  hands[0].joints = tips(0.08);
  input.update();
  await sleep(350);
  assert.equal(selected, 0);

  hands[0].joints = tips(0.01);
  input.update();
  await sleep(350);
  assert.equal(selected, 1);
});
