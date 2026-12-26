/** node --test tests/bazaar-current.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import { currentOffersSince } from '../src/lib/bazaar-current.js';

const db = (reply) => {
  const q = { from: () => q, select: () => q, order: () => q, limit: async () => { q.calls += 1; return reply; }, calls: 0 };
  return q;
};

test('counts from two days before the newest offer, and remembers it for ten minutes', async () => {
  assert.equal(await currentOffersSince(db({ data: [] })), '1970-01-01T00:00:00.000Z', 'an empty table hides nothing');
  await assert.rejects(currentOffersSince(db({ error: { message: 'down' } })), /down/);
  const sb = db({ data: [{ last_seen_at: '2026-12-26T15:25:00+00:00' }] });
  const t = Date.now();
  assert.equal(await currentOffersSince(sb, t), '2026-12-24T15:25:00.000Z');
  await currentOffersSince(sb, t + 60_000);
  assert.equal(sb.calls, 1);
  await currentOffersSince(sb, t + 11 * 60_000);
  assert.equal(sb.calls, 2);
});
