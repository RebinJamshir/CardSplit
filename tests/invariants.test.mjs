import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { epochMs, formatInr, MAX_PAISE, MAX_TIME, paise, parseInr, uuid } from '../src/invariants.ts';

test('paise and INR amounts round-trip without float arithmetic', () => {
  for (const amount of [1, 9, 10, 100, 10_001, MAX_PAISE]) assert.equal(parseInr(formatInr(amount)), amount);
  for (const value of ['1.001', '1e2', '01', '-1', '0.00', '10000000000.01']) assert.throws(() => parseInr(value));
  for (const value of [1.25, 0, -1, NaN, Infinity, MAX_PAISE + 1, '100']) assert.equal(paise.safeParse(value).success, false);
});

test('accepts generated UUIDv4 and bounded integer epoch milliseconds', () => {
  assert.equal(uuid.safeParse(randomUUID()).success, true);
  assert.equal(uuid.safeParse('x'.repeat(36)).success, false);
  assert.equal(epochMs.safeParse(MAX_TIME).success, true);
  for (const value of [-1, 1.5, MAX_TIME + 1, '0']) assert.equal(epochMs.safeParse(value).success, false);
});
