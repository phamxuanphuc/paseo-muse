import { DatabaseSync } from 'node:sqlite';
import { accountTools } from '../account-tools.js';
import test from 'node:test';
import assert from 'node:assert/strict';
test('connection failure sorts last, recovers, and skill changes are scoped and atomic', async () => {
  const db = new DatabaseSync(':memory:');
  const accounts = ['a', 'b', 'c'].map((id) => ({ id, status: 'signed_in' }));
  let fail = true;
  const bridge = {
    list: async () => accounts,
    check: async (id) => {
      if (id === 'a' && fail) throw Error('offline');
      return 'signed_in';
    },
  };
  const tools = accountTools(db, bridge, () => false);
  await tools.execute('health_check', {});
  assert.equal(tools.decorate(accounts).at(-1).id, 'a');
  assert(!tools.available('a'));
  fail = false;
  await tools.execute('health_check', { accountIds: ['a'] });
  assert(tools.available('a'));
  const skill = { name: 'brief', content: 'Short' };
  await tools.execute('install_skill', { ...skill, accountId: 'b' });
  await assert.rejects(tools.execute('install_skill_batch', { name: 'brief', content: 'Long', all: true }));
  assert.equal(tools.apply('a', 'task'), 'task');
  assert.match(accountTools(db, bridge, () => false).apply('b', 'task'), /Short/);
  db.close();
});
