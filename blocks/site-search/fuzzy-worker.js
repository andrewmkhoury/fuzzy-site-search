/* global globalThis */

import { SearchIndex } from './core.js';
import { getStopWords } from './stop-words.js';

const FIELDS = [
  { name: 'title', weight: 3, get: (row) => row.header || row.title || '' },
  { name: 'text', weight: 1, get: (row) => row.text || row.description || '' },
  { name: 'path', weight: 0.5, get: (row) => (row.path || '').split('/').pop() },
];

let index;
let locale = 'en';
let stopWords = new Set();
let initialization;

function normalizedToken(token) {
  return token.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

function searchableTerms(query) {
  const segmenter = new Intl.Segmenter(locale, { granularity: 'word' });
  return Array.from(segmenter.segment(String(query || ''))).reduce((terms, part) => {
    if (!part.isWordLike) return terms;
    const normalized = normalizedToken(part.segment);
    if (normalized.length >= 2 && !stopWords.has(normalized)) terms.push(part.segment);
    return terms;
  }, []);
}

async function runSearch(data) {
  try {
    await initialization;
    if (!index) throw new Error('Search index is not initialized');
    const terms = searchableTerms(data.query);
    const results = (terms.length
      ? index.search(terms.join(' ')).filter(({ matchedCount }) => (
        matchedCount === terms.length
      ))
      : [])
      .map(({ document, matches }) => ({
        document,
        matchedTerms: matches.map(({ term }) => term.normalized),
      }));
    globalThis.postMessage({ type: 'results', requestId: data.requestId, results });
  } catch {
    globalThis.postMessage({ type: 'results', requestId: data.requestId, results: [] });
  }
}

globalThis.addEventListener('message', ({ data }) => {
  if (data.type === 'init') {
    locale = data.locale || 'en';
    initialization = (async () => {
      stopWords = await getStopWords(locale);
      index = new SearchIndex({ locale, stopWords, fields: FIELDS });
      data.documents.forEach((row) => index.addDocument(row));
    })();
    return;
  }

  if (data.type === 'search' && initialization) runSearch(data);
});
