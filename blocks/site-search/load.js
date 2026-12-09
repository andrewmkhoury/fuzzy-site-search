/* global globalThis */

const PAGE_SIZE = 1000;
const FETCH_CONCURRENCY = 3;

/**
 * @typedef {object} LoadResponse
 * @property {object[]} data Page data
 * @property {number} total Total number of rows
 * @property {string[]} columns Column names
 */
export default class Loader {
  #source;

  /**
   * @param {string} source The query index URL
   */
  constructor(source) {
    this.#source = source;
  }

  /**
   * Add EDS query-index pagination parameters to the source URL.
   * @param {number} offset Row offset
   * @returns {string} Paginated URL
   */
  #pageUrl(offset) {
    const url = new URL(this.#source, globalThis.location.href);
    url.searchParams.set('limit', String(PAGE_SIZE));
    url.searchParams.set('offset', String(offset));
    return url.href;
  }

  /**
   * Fetch one page from the EDS query index.
   * @param {number} offset Row offset
   * @returns {Promise<LoadResponse>} Page and total row count
   */
  async fetchPage(offset) {
    const response = await fetch(this.#pageUrl(offset));
    if (!response.ok) {
      throw new Error(`Search index request failed: ${response.status}`);
    }

    const json = await response.json();
    const data = Array.isArray(json?.data) ? json.data : [];
    const columns = Array.isArray(json?.columns) ? json.columns : [];
    return {
      data,
      columns,
      total: Number(json?.total) || data.length,
    };
  }

  /**
   * Fetches remaining pages with a rolling pool and invokes the callback in source order.
   * @param {number} total the total number of items
   * @param {function(LoadResponse): void} onPage Callback for each fetched page
   */
  async fetchPages(total, onPage) {
    let nextOffset = PAGE_SIZE;
    let nextAppendOffset = PAGE_SIZE;
    let failure;
    const completedPages = new Map();
    const pageCount = Math.ceil((total - PAGE_SIZE) / PAGE_SIZE);
    const workerCount = Math.min(FETCH_CONCURRENCY, pageCount);

    const runWorker = () => {
      if (failure || nextOffset >= total) return Promise.resolve();

      const offset = nextOffset;
      nextOffset += PAGE_SIZE;
      return this.fetchPage(offset)
        .then((page) => {
          completedPages.set(offset, page);
          while (completedPages.has(nextAppendOffset)) {
            onPage(completedPages.get(nextAppendOffset));
            completedPages.delete(nextAppendOffset);
            nextAppendOffset += PAGE_SIZE;
          }
          return runWorker();
        })
        .catch((error) => {
          failure = failure || error;
        });
    };

    await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
    if (failure) {
      throw failure;
    }
  }
}
