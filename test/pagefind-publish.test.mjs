import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterApplicableConfigs,
  isConfigApplicable,
  outputDirFromConfig,
} from '../scripts/pagefind-publish.mjs';

const configs = [
  {
    name: 'machines',
    bundle: '/pagefind-machines/pagefind.js',
    paths: '/machines, /retrofits',
    'exclude-paths': '/machines/archive',
  },
  {
    name: 'blog',
    bundle: '/pagefind-blog/pagefind.js',
    paths: '/blog',
  },
  {
    name: 'site',
    bundle: '/pagefind/pagefind.js',
    'exclude-paths': '/fragments, /tools',
  },
];

test('filterApplicableConfigs matches only configs whose path rules cover the published page', () => {
  const matched = filterApplicableConfigs(configs, ['/machines/cnc-control-retrofit']);
  assert.deepEqual(matched.map((c) => c.name), ['machines', 'site']);
});

test('exclude-paths prevents a config from rebuilding when an excluded page publishes', () => {
  assert.equal(isConfigApplicable(configs[0], ['/machines/archive/old-mill']), false);
  assert.equal(isConfigApplicable(configs[2], ['/fragments/router-promo']), false);
  const matched = filterApplicableConfigs(configs, ['/fragments/router-promo']);
  assert.deepEqual(matched.map((c) => c.name), []);
});

test('empty changedPaths rebuilds all enabled configs', () => {
  const matched = filterApplicableConfigs(configs, []);
  assert.equal(matched.length, 3);
});

test('outputDirFromConfig derives bundle directory cleanly', () => {
  assert.equal(outputDirFromConfig({ bundle: '/pagefind-machines/pagefind.js' }), 'pagefind-machines');
  assert.equal(outputDirFromConfig({}), 'pagefind');
});
