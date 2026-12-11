#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';

function list(value) {
  if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean);
  return String(value || '').split(',').map((item) => item.trim()).filter(Boolean);
}

function normalizePrefix(value) {
  const clean = String(value || '').trim().replace(/\/+$/, '');
  if (!clean) return '/';
  return clean.startsWith('/') ? clean : `/${clean}`;
}

function normalizePath(urlOrPath) {
  let pathname = String(urlOrPath || '/');
  try {
    pathname = new URL(pathname, 'https://search.invalid').pathname;
  } catch { /* use raw */ }
  return pathname.replace(/\/+$/, '') || '/';
}

export function matchesPathRules(urlOrPath, include = [], exclude = []) {
  const includeRules = list(include).map(normalizePrefix);
  const excludeRules = list(exclude).map(normalizePrefix);
  if (!includeRules.length && !excludeRules.length) return true;
  const normalized = normalizePath(urlOrPath);
  const isMatch = (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`);
  if (excludeRules.some(isMatch)) return false;
  if (!includeRules.length) return true;
  return includeRules.some(isMatch);
}

export function isConfigApplicable(config, changedPaths = []) {
  const paths = list(changedPaths);
  if (!paths.length) return true;
  if (config?.enabled === false || config?.['pagefind-enabled'] === false) return false;
  const include = config?.paths || config?.include || '';
  const exclude = config?.['exclude-paths'] || config?.exclude || '';
  return paths.some((p) => matchesPathRules(p, include, exclude));
}

export function filterApplicableConfigs(configs, changedPaths = []) {
  return (Array.isArray(configs) ? configs : []).filter(
    (config) => isConfigApplicable(config, changedPaths),
  );
}

export function outputDirFromConfig(config = {}) {
  if (config.output) return String(config.output).replace(/^\/+|\/+$/g, '');
  const bundle = String(config.bundle || '/pagefind/pagefind.js').trim();
  const dir = bundle.replace(/^\/+/, '').replace(/\/[^/]+$/, '');
  return dir || 'pagefind';
}

export async function loadSearchConfigs({ configFile = 'search-configs.json', site = '' } = {}) {
  try {
    const raw = await readFile(resolve(configFile), 'utf8');
    const parsed = JSON.parse(raw);
    const rows = Array.isArray(parsed) ? parsed : parsed?.data || parsed?.configs || [];
    if (rows.length) return rows;
  } catch { /* fall back to remote or default */ }

  if (site) {
    try {
      const headers = process.env.PAGEFIND_SITE_TOKEN
        ? { authorization: `Bearer ${process.env.PAGEFIND_SITE_TOKEN}` }
        : undefined;
      const resp = await fetch(new URL(`/${configFile.replace(/^\/+/, '')}`, site), { headers });
      if (resp.ok) {
        const parsed = await resp.json();
        const rows = Array.isArray(parsed) ? parsed : parsed?.data || parsed?.configs || [];
        if (rows.length) return rows;
      }
    } catch { /* fall back to default */ }
  }

  return [{
    name: 'default',
    bundle: '/pagefind/pagefind.js',
    output: 'pagefind',
    paths: '',
    'exclude-paths': '',
  }];
}

function runIndexBuild(args) {
  return new Promise((resolvePromise, reject) => {
    const script = new URL('./pagefind-source.mjs', import.meta.url).pathname;
    const child = spawn(process.execPath, [script, ...args], { stdio: 'inherit' });
    child.once('error', reject);
    child.once('exit', (code) => (code === 0
      ? resolvePromise()
      : reject(new Error(`pagefind-source exited with ${code}`))));
  });
}

async function main() {
  const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, value, index, all) => {
    if (value.startsWith('--')) {
      pairs.push([value.slice(2), all[index + 1]?.startsWith('--') ? 'true' : all[index + 1]]);
    }
    return pairs;
  }, []));

  const site = args.site || process.env.SITE_URL;
  if (!site) throw new Error('--site or SITE_URL is required');

  const changedPaths = list(args.paths || args.path || process.env.CHANGED_PATHS || '');
  const configs = await loadSearchConfigs({
    configFile: args.configs || 'search-configs.json',
    site,
  });
  const applicable = filterApplicableConfigs(configs, changedPaths);

  if (!applicable.length) {
    console.log(JSON.stringify({
      site,
      changedPaths,
      rebuilt: [],
      skipped: configs.length,
      reason: 'No search configs apply to changed paths',
    }));
    return;
  }

  const rebuilt = [];
  // Sequential rebuilds avoid competing Playwright/Pagefind crawls against the same site.
  await applicable.reduce(async (prev, config) => {
    await prev;
    const output = outputDirFromConfig(config);
    const buildArgs = ['--site', site, '--output', output];
    if (config['title-suffix']) buildArgs.push('--title-suffix', config['title-suffix']);
    await runIndexBuild(buildArgs);
    rebuilt.push({ name: config.name || output, output });
  }, Promise.resolve());

  console.log(JSON.stringify({ site, changedPaths, rebuilt }));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
