import test from 'node:test';
import assert from 'node:assert/strict';
import { correctQuery, damerauLevenshtein } from '../blocks/site-search/fuzzy.js';

test('damerauLevenshtein treats adjacent transposition as distance 1', () => {
  assert.equal(damerauLevenshtein('retorfit', 'retrofit', 2), 1);
  assert.equal(damerauLevenshtein('mchine', 'machine', 2), 1);
});

test('correctQuery fixes typos against index vocabulary and leaves valid words intact', () => {
  const vocab = ['CNC', 'Control', 'Retrofit', 'Machine', 'Router'];
  assert.equal(correctQuery('retorfit', vocab), 'retrofit');
  assert.equal(correctQuery('mchine roter', vocab), 'machine router');
  assert.equal(correctQuery('retrofit', vocab), null);
});
