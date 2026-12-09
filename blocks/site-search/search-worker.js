/* global globalThis */
import SearchIndex from './core.js';
import Loader from './load.js';

let indexPromise;
let indexConfig;
let indexLoader;

/**
 * Current search index and state
 * @type {SearchIndex}
 */
let searchIndex;
let latestSearch;
let indexComplete = false;
let indexIncomplete = false;

/**
 * Create the configured search index.
 * @param {object} config Worker initialization data
 * @returns {Promise<SearchIndex>} Search index ready to receive documents
 */
function createSearchIndex(config) {
  return SearchIndex.create({
    locale: config.locale || 'en',
    fields: [
      { name: 'title', weight: 3, get: (result) => result.header || result.title || '' },
      { name: 'description', weight: 1 },
      { name: 'path', weight: 0.5, get: (result) => (result.path || '').split('/').pop() },
    ],
  });
}

/**
 * Adapt core matches to the small shape consumed by the search block renderer.
 * @param {Array<{document: object, matches: Array}>} results Core search results
 * @returns {Array<{document: object, matches: Array<{field: string, text: string}>}>}
 */
function toRenderableResults(results) {
  return results.map(({ document, matches }) => ({
    document,
    matches: matches.map(({ field, query }) => ({
      field: field.name,
      text: query.text,
    })),
  }));
}

/**
 * Send updated results for the latest query as the index grows.
 * @param {boolean} complete Whether all pages have been indexed
 * @param {boolean} [incomplete] Whether loading stopped before all rows arrived
 */
function publishLatestResults(complete = indexComplete, incomplete = indexIncomplete) {
  if (!latestSearch || !searchIndex) {
    return;
  }
  globalThis.postMessage({
    type: 'results',
    requestId: latestSearch.requestId,
    results: toRenderableResults(searchIndex.search(latestSearch.query)),
    complete,
    incomplete,
  });
}

/**
 * Append one fetched page and publish updated results if a query is active.
 * @param {{data: object[], total: number}} page Fetched index page
 * @returns {void}
 */
function appendPage(page) {
  page.data.forEach((document) => searchIndex.addDocument(document));
  publishLatestResults(false);
}

/**
 * Fetch and append remaining pages in small concurrent batches.
 * @param {number} total Total rows reported by EDS
 * @returns {Promise<void>}
 */
async function loadRemainingPages(total) {
  await indexLoader.fetchPages(total, appendPage);
  indexComplete = true;
  indexIncomplete = false;
  publishLatestResults(true);
}

/**
 * Fetch and index the first page, then continue loading pages in the background.
 * @param {object} config Worker initialization data
 * @returns {Promise<{search: (query: string) => Array}>} Ready search index
 */
function initializeSearchIndex(config) {
  if (!indexPromise) {
    indexConfig = config;
    indexPromise = (async () => {
      indexLoader = new Loader(config.source);
      const [firstPage, createdIndex] = await Promise.all([
        indexLoader.fetchPage(0),
        createSearchIndex(config),
      ]);
      searchIndex = createdIndex;
      firstPage.data.forEach((document) => searchIndex.addDocument(document));
      indexComplete = firstPage.data.length >= firstPage.total;
      if (!indexComplete) {
        loadRemainingPages(firstPage.total).catch((error) => {
          indexComplete = true;
          indexIncomplete = true;
          globalThis.postMessage({
            type: 'error',
            requestId: latestSearch?.requestId,
            message: error.message,
            fatal: false,
            results: latestSearch
              ? toRenderableResults(searchIndex.search(latestSearch.query))
              : [],
            incomplete: true,
          });
        });
      }
      return searchIndex;
    })();
  }
  return indexPromise;
}

globalThis.addEventListener('message', ({ data }) => {
  if (data.type === 'init') {
    initializeSearchIndex(data).catch(() => {
      // The error is returned with the next search request so the UI can respond to it.
    });
    return;
  }

  if (data.type === 'search') {
    latestSearch = { query: data.query, requestId: data.requestId };
    if (!indexConfig) {
      globalThis.postMessage({
        type: 'error',
        requestId: data.requestId,
        message: 'Search index has not been initialized.',
        fatal: true,
      });
      return;
    }

    initializeSearchIndex(indexConfig)
      .then(() => {
        if (latestSearch.requestId === data.requestId) {
          publishLatestResults(indexComplete, indexIncomplete);
        }
      })
      .catch((error) => {
        globalThis.postMessage({
          type: 'error',
          requestId: data.requestId,
          message: error.message,
          fatal: true,
        });
      });
  }
});
