let runtimePromise;

function canonicalPath(value) {
  const raw = String(value || '');
  try {
    const url = new URL(raw, 'https://search.invalid');
    return url.pathname.replace(/\/$/, '') || '/';
  } catch {
    return raw.replace(/\/$/, '') || '/';
  }
}

async function pagefind(config) {
  runtimePromise ||= import(config['pagefind-bundle'] || '/pagefind/pagefind.js')
    .then(async (module) => {
      const runtime = module.default || module;
      await runtime.options({ bundlePath: config['pagefind-base'] || '/pagefind/' });
      await runtime.init();
      return runtime;
    })
    .catch((error) => {
      runtimePromise = null;
      throw error;
    });
  return runtimePromise;
}

export default {
  async transformResults(query, results, { config }) {
    try {
      const response = await (await pagefind(config)).search(query);
      const data = await Promise.all((response.results || []).slice(0, Number(config['pagefind-limit']) || 10).map(({ data: getData }) => getData()));
      const primary = new Set(results.map(({ document }) => canonicalPath(document.path)));
      const origin = config['pagefind-origin'];
      const extra = data.filter((item) => !primary.has(canonicalPath(item.url))).map((item) => ({
        document: {
          ...item.meta,
          path: origin && origin !== 'local' ? new URL(item.url, origin).href : item.url,
          title: item.meta?.title || item.url,
          description: item.excerpt || item.meta?.description || '',
        },
        matches: [],
      }));
      return [...results, ...extra];
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('Pagefind search add-on failed.', error);
      return results;
    }
  },
};
