// The save rules of the service with a fake repository (dependency injection): no database is needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDesignService } from '../src/services/design.service.js';
import { approvedModels } from '../src/approved-models.js';

const CHAIR = '11111111-1111-1111-1111-111111111111';
const ITEM = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const piece = (changes = {}) => ({ itemId: ITEM, furnitureId: CHAIR, posX: 0, posZ: 0, yawDeg: 0, ...changes });

function fakeRepository({ status = 'ok', entry = { modelKey: 'armchair_01', widthM: 0.85, depthM: 0.85 } } = {}) {
  const saved = [];
  return {
    saved,
    async create(userId, design, check) {
      check(new Map(entry ? [[CHAIR, entry]] : []));
      saved.push({ userId, design });
      return status === 'ok' ? { status, designId: 'new-id' } : { status };
    },
    findByOwner: async (userId, designId) => ({ userId, designId }),
  };
}

test('the service gives the repository the owner and a cleaned design', async () => {
  const repo = fakeRepository();
  const result = await createDesignService(repo, approvedModels)
    .create('ann', { name: ' Room ', userId: 'ben', items: [piece({ itemId: ITEM.toUpperCase(), posX: 0.12345, extra: 'x' })] });
  assert.deepEqual(result, { userId: 'ann', designId: 'new-id' });
  assert.deepEqual(repo.saved, [{ userId: 'ann', design: { name: 'Room', items: [piece({ posX: 0.123 })] } }]);
});

test('invalid input never reaches the repository', async () => {
  const repo = fakeRepository();
  const service = createDesignService(repo, approvedModels);
  for (const body of [undefined, {}, { name: 'r' }, { name: '', items: [] }, { name: 'r', items: [piece({ yawDeg: 20 })] }]) {
    await assert.rejects(service.create('ann', body), { status: 400 });
  }
  assert.deepEqual(repo.saved, []);
});

test('a missing entry, a wall and a conflict are reported with their status', async () => {
  const create = (repo, item = piece()) => createDesignService(repo, approvedModels).create('ann', { name: 'r', items: [item] });
  await assert.rejects(create(fakeRepository({ entry: null })), { status: 400, message: /no longer in the catalog/ });
  await assert.rejects(create(fakeRepository(), piece({ posX: 2 })), { status: 400, message: /wall/ });
  await assert.rejects(create(fakeRepository({ entry: { modelKey: 'x', widthM: 1, depthM: 1 } })), { status: 400, message: /not approved/ });
  await assert.rejects(create(fakeRepository({ status: 'conflict' })), { status: 409 });
});
