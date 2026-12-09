import test from 'node:test';
import assert from 'node:assert/strict';
import { addonSuggestions, applyResultAddons, renderAddons } from '../blocks/site-search/addons.js';

test('suggestions merge in plugin order and deduplicate case-insensitively', async () => {
  const addons = [
    { name: 'first', suggest: async () => [{ suggestion: 'Courses' }, { suggestion: 'News' }] },
    { name: 'second', suggest: async () => [{ suggestion: 'courses' }, { suggestion: 'Jobs' }] },
  ];
  assert.deepEqual(await addonSuggestions('co', addons), [
    { suggestion: 'Courses' },
    { suggestion: 'News' },
    { suggestion: 'Jobs' },
  ]);
});

test('result transforms run in order and isolate failures', async () => {
  const addons = [
    { name: 'broken', transformResults: async () => { throw new Error('nope'); } },
    { name: 'append', transformResults: async (query, results) => [...results, { document: { path: '/guide', title: query }, matches: [] }] },
  ];
  assert.deepEqual(await applyResultAddons('guide', [{ document: { path: '/home' }, matches: [] }], addons), [
    { document: { path: '/home' }, matches: [] },
    { document: { path: '/guide', title: 'guide' }, matches: [] },
  ]);
});

test('render hooks receive the final result context', async () => {
  let received;
  await renderAddons('warranty', {}, [{ name: 'fragment', render: async (query, container, context) => { received = { query, container, context }; } }], { config: { feature: true } });
  assert.equal(received.query, 'warranty');
  assert.equal(received.context.config.feature, true);
});
