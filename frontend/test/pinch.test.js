// One physical pinch must act exactly once, with or without the browser's own select event.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPinch } from '../public/pinch.js';

function make(headset) {
  let time = 1000;
  const timers = [];
  const acts = [];
  const pinch = createPinch({
    headset,
    onSelect: (source) => acts.push(source),
    now: () => time,
    later: (run, ms) => timers.push({ run, at: time + ms }),
  });
  const wait = (ms) => {
    time += ms;
    for (const t of timers.splice(0)) t.at <= time ? t.run() : timers.push(t);
  };
  return { pinch, acts, wait };
}
const shake = (pinch, wait) => [0.019, 0.022, 0.018, 0.025, 0.019].forEach((d) => (pinch.joints(d), wait(100)));

test('with the system event, holding and releasing a shaking pinch acts once', () => {
  const { pinch, acts, wait } = make();
  pinch.joints(0.01);
  pinch.system();
  wait(600);
  shake(pinch, wait);
  pinch.joints(0.08);
  wait(600);
  assert.deepEqual(acts, ['system-select']);
});

test('without a system event, shaking around 2 cm is still one pinch; opening wide allows the next', () => {
  const { pinch, acts, wait } = make();
  shake(pinch, wait);
  assert.equal(acts.length, 1);
  pinch.joints(0.05);
  wait(500);
  pinch.joints(0.01);
  wait(300);
  assert.deepEqual(acts, ['joint-pinch-fallback', 'joint-pinch-fallback']);
});

test('two starts within a moment act once', () => {
  const { pinch, acts, wait } = make();
  pinch.joints(0.01);
  wait(50);
  pinch.joints(0.05);
  wait(50);
  pinch.joints(0.01);
  wait(400);
  assert.equal(acts.length, 1);
});

test('a late system event after the fallback is ignored, and later pinches use the system event only', () => {
  const { pinch, acts, wait } = make();
  pinch.joints(0.01);
  wait(300);
  assert.equal(pinch.system(), false);
  pinch.joints(null);
  wait(1000);
  pinch.joints(0.01);
  wait(300);
  assert.deepEqual(acts, ['joint-pinch-fallback']);
});

// Seen on a real Quest 2: the resting left hand's fingers came within 2 cm, and the selected piece moved.
test('after either hand has given the system event, a resting hand cannot pinch by distance', () => {
  const headset = {};
  const right = make(headset);
  const left = make(headset);
  left.pinch.joints(0.01); // already waiting for its fallback when the other hand proves the event works
  right.pinch.system();
  left.wait(300);
  left.pinch.joints(0.08);
  wait1000AndCloseAgain(left);
  assert.deepEqual(left.acts, []);
});

function wait1000AndCloseAgain({ pinch, wait }) {
  wait(1000);
  pinch.joints(0.01);
  wait(300);
}

// The gap left by the rule above: on a freshly loaded page nothing has been selected yet. A hand whose profile
// says it has a select action (the Quest 2 reports "generic-hand-select") never needs the distance at all.
test('a hand with the select profile cannot pinch by distance, even before the first select', () => {
  const headset = {};
  const { pinch, acts, wait } = make(headset);
  pinch.connected(['oculus-hand', 'generic-hand', 'generic-hand-select']);
  pinch.joints(0.01);
  wait(300);
  assert.deepEqual(acts, []);
  assert.equal(pinch.system(), true);
  assert.deepEqual(acts, ['system-select']);
});

test('a hand without the select profile keeps the distance fallback', () => {
  const { pinch, acts, wait } = make();
  pinch.connected(['generic-hand']);
  pinch.joints(0.01);
  wait(300);
  assert.deepEqual(acts, ['joint-pinch-fallback']);
});

// The waiting fallback belongs to the moment it started in. If the hand is lost meanwhile, it must not act later.
test('tracking lost and recovered with an open hand: the waiting fallback never acts', () => {
  const { pinch, acts, wait } = make();
  pinch.joints(0.01);
  wait(50);
  pinch.joints(null);
  wait(50);
  pinch.joints(0.08);
  wait(300);
  assert.deepEqual(acts, []);
  pinch.joints(0.01); // the next deliberate pinch works as before
  wait(300);
  assert.deepEqual(acts, ['joint-pinch-fallback']);
});

test('a disconnected hand or an ended session drops the waiting fallback', () => {
  const { pinch, acts, wait } = make();
  pinch.joints(0.01);
  pinch.cancel();
  wait(300);
  assert.deepEqual(acts, []);
  pinch.joints(0.08); // back in a new session
  pinch.joints(0.01);
  wait(300);
  assert.deepEqual(acts, ['joint-pinch-fallback']);
});

test('a pinch held through a tracking loss does not act a second time', () => {
  const { pinch, acts, wait } = make();
  pinch.joints(0.01);
  wait(300);
  pinch.joints(null);
  wait(1000);
  pinch.joints(0.01); // still closed when the hand comes back
  wait(300);
  assert.equal(acts.length, 1);
  pinch.joints(0.08); // opened, then pinched again
  wait(600);
  pinch.joints(0.01);
  wait(300);
  assert.equal(acts.length, 2);
});

test('a quick deliberate pinch, released before the fallback fires, still acts once', () => {
  const { pinch, acts, wait } = make();
  pinch.joints(0.01);
  wait(100);
  pinch.joints(0.08);
  wait(200);
  assert.deepEqual(acts, ['joint-pinch-fallback']);
});
