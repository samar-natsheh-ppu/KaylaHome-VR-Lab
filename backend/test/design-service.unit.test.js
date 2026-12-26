import test from 'node:test';
import assert from 'node:assert/strict';
import { createDesignService } from '../src/services/design.service.js';

const OWN = '11111111-1111-1111-1111-111111111111';
const calls = [];
// A fake repository with the same functions as the real one: no database is needed.
const fake = {
  listByOwner: async (userId) => { calls.push(['list', userId]); return userId === 'ann' ? [{ designId: OWN }] : []; },
  findByOwner: async (userId, designId) => {
    calls.push(['find', userId, designId]);
    return userId === 'ann' && designId === OWN ? { designId, items: [] } : null;
  },
};
const service = createDesignService(fake);

test('the service works with any repository and always passes the owner to it', async () => {
  assert.deepEqual(await service.list('ann'), [{ designId: OWN }]);
  assert.deepEqual(await service.list('ben'), []);
  assert.equal((await service.get('ann', OWN)).designId, OWN);
  assert.deepEqual(calls, [['list', 'ann'], ['list', 'ben'], ['find', 'ann', OWN]]);
});

test("another owner's design, an unknown one and a bad ID are all 404", async () => {
  calls.length = 0;
  await assert.rejects(service.get('ben', OWN), { status: 404, message: 'design not found' });
  await assert.rejects(service.get('ann', '22222222-2222-2222-2222-222222222222'), { status: 404, message: 'design not found' });
  await assert.rejects(service.get('ann', 'abc'), { status: 404, message: 'design not found' });
  assert.equal(calls.length, 2); // a bad ID never reaches the repository
});
