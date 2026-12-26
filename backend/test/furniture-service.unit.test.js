// The catalog rules without a database (BR-05, FR-04 to FR-06): the service gets a fake repository.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createFurnitureService } from '../src/services/furniture.service.js';
import { approvedModels } from '../src/approved-models.js';

const ID = '00000000-0000-4000-8000-000000000001';
function make(answers = {}) {
  const calls = [];
  const fake = {
    list: async () => [],
    create: async (entry) => { calls.push(['create', entry]); return entry; },
    update: async (id, entry) => { calls.push(['update', id]); return answers.update ?? { status: 'ok', entry }; },
    remove: async (id) => { calls.push(['remove', id]); return answers.remove ?? 'ok'; },
  };
  return { service: createFurnitureService(fake, approvedModels), calls };
}
const entry = { name: ' Chair ', category: 'Seating', modelKey: 'armchair_01' };

test('the size comes from the approved model, never from the client', async () => {
  const { service, calls } = make();
  await service.create({ ...entry, widthM: 9, depthM: 9, heightM: 9, furnitureId: ID });
  assert.deepEqual(calls, [['create', { name: 'Chair', category: 'Seating', modelKey: 'armchair_01', widthM: 0.85, depthM: 0.85, heightM: 0.9 }]]);
});

test('an unapproved model or a bad field never reaches the repository', async () => {
  const { service, calls } = make();
  for (const input of [{ ...entry, modelKey: 'sideboard_99' }, { ...entry, modelKey: '__proto__' }, { ...entry, name: '' }, undefined]) {
    await assert.rejects(service.create(input), { status: 400 });
    await assert.rejects(service.update(ID, input), { status: 400 });
  }
  assert.deepEqual(calls, []);
});

test('a bad ID is 404 without asking the repository', async () => {
  const { service, calls } = make();
  await assert.rejects(service.update('abc', entry), { status: 404 });
  await assert.rejects(service.remove('abc'), { status: 404 });
  assert.deepEqual(calls, []);
});

test('what the repository reports becomes 404 or 409', async () => {
  await assert.rejects(make({ update: { status: 'missing' } }).service.update(ID, entry), { status: 404 });
  await assert.rejects(make({ update: { status: 'referenced' } }).service.update(ID, entry), { status: 409 });
  await assert.rejects(make({ remove: 'missing' }).service.remove(ID), { status: 404 });
  await assert.rejects(make({ remove: 'referenced' }).service.remove(ID), { status: 409 });
  await make().service.remove(ID);
});

test('BR-03, BR-05: every approved model stands under the 2.75 m ceiling', () => {
  assert.equal(approvedModels.size, 5);
  for (const model of approvedModels.values()) assert.ok(model.heightM > 0 && model.heightM < 2.75, model.modelKey);
});
