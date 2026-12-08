/**
 * Compare conventional BM25 results with BM25-ranked fuzzy results from
 * /query-index.json. Optional authored content is rendered as a search-tips callout.
 */

function collectNodes(block) {
  const out = [];
  block.querySelectorAll(':scope > div > div').forEach((cell) => {
    if (cell.children.length) out.push(...cell.children);
    // Preserve text-only authored cells as paragraphs in the tips callout.
    else if (cell.textContent.trim()) {
      const p = document.createElement('p');
      p.append(...cell.childNodes);
      out.push(p);
    }
  });
  return out;
}

function el(tag, className, attrs = {}) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
  return node;
}

const INDEX = '/query-index.json';
const EXCERPT_WORDS = 30;
let indexPromise;
let fuzzyWorker;
let fuzzyRequestId = 0;
const fuzzyRequests = new Map();

function loadIndex() {
  if (!indexPromise) {
    indexPromise = fetch(INDEX)
      .then((res) => (res.ok ? res.json() : { data: [] }))
      .then((json) => (json.data || []).filter((row) => row.path && row.robots !== 'noindex'))
      .catch(() => []);
  }
  return indexPromise;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const termsOf = (q) => q.toLowerCase().split(/\s+/).filter(Boolean);
const termRe = (terms, flags) => new RegExp(`(^|[^\\p{L}\\p{N}])(${terms.map(escapeRe).join('|')})`, flags);

// BM25 over indexed main text (k1 1.2, b 0.75); title matches receive extra weight.
const K1 = 1.2;
const B = 0.75;
const H1_WEIGHT = 7;

function rank(rows, terms) {
  const lengths = rows.map((row) => String(row.text || '').split(/\s+/).length);
  const avg = lengths.reduce((a, b) => a + b, 0) / (lengths.length || 1);
  return rows.map((row, i) => {
    let score = 0;
    const all = terms.every((t) => {
      const re = termRe([t], 'giu');
      const inTitle = (String(row.title || '').match(re) || []).length;
      const inText = (String(row.text || '').match(re) || []).length;
      const tf = inText + (H1_WEIGHT - 1) * inTitle;
      score += (tf * (K1 + 1)) / (tf + K1 * (1 - B + (B * lengths[i]) / avg));
      return inTitle + inText > 0;
    });
    return all ? { row, score, i } : null;
  }).filter(Boolean)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((r) => r.row);
}

function excerpt(text, terms) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const re = termRe(terms, 'iu');
  const hit = Math.max(0, words.findIndex((w) => re.test(w)));
  const start = Math.max(0, Math.min(hit - 10, words.length - EXCERPT_WORDS));
  const p = document.createElement('p');
  p.className = 'site-search-result-excerpt';
  words.slice(start, start + EXCERPT_WORDS).forEach((w, n) => {
    if (n) p.append(' ');
    if (re.test(w)) {
      const mark = document.createElement('mark');
      mark.textContent = w;
      p.append(mark);
    } else p.append(w);
  });
  return p;
}

function resultItem(row, terms, index) {
  const li = document.createElement('li');
  li.className = 'site-search-result';
  li.dataset.resultIndex = index;
  const card = document.createElement('div');
  card.className = 'site-search-result-card';
  const content = document.createElement('div');
  content.className = 'site-search-result-content';
  const title = document.createElement('p');
  title.className = 'site-search-result-title';
  const link = document.createElement('a');
  link.className = 'site-search-result-link';
  link.href = row.path;
  link.textContent = (row.title || row.path).trim();
  title.append(link);
  content.append(title, excerpt(row.text || row.description, terms));
  card.append(content);
  li.append(card);
  return li;
}

function startFuzzyWorker(rows) {
  if (fuzzyWorker) return fuzzyWorker;

  try {
    const worker = new Worker(new URL('./fuzzy-worker.js', import.meta.url), { type: 'module' });
    worker.addEventListener('message', ({ data }) => {
      if (data.type !== 'results') return;
      const resolve = fuzzyRequests.get(data.requestId);
      if (resolve) {
        fuzzyRequests.delete(data.requestId);
        resolve(data.results || []);
      }
    });
    worker.addEventListener('error', () => {
      fuzzyRequests.forEach((resolve) => resolve([]));
      fuzzyRequests.clear();
      worker.terminate();
      if (fuzzyWorker === worker) fuzzyWorker = null;
    });
    worker.postMessage({
      type: 'init',
      documents: rows,
      locale: document.documentElement.lang || 'en',
    });
    fuzzyWorker = worker;
    return worker;
  } catch {
    // Keep the existing search available if workers are unsupported.
    return null;
  }
}

function searchFuzzy(rows, query) {
  const worker = startFuzzyWorker(rows);
  if (!worker) return Promise.resolve([]);

  fuzzyRequestId += 1;
  const requestId = fuzzyRequestId;
  return new Promise((resolve) => {
    fuzzyRequests.set(requestId, resolve);
    worker.postMessage({ type: 'search', query, requestId });
  });
}

function announce(text) {
  const region = document.querySelector('.site-search-announcer [aria-live="polite"]');
  if (region) region.textContent = text;
}

function resultSection(label, engine) {
  const section = el('section', `site-search-result-set site-search-result-set--${engine}`);
  const heading = el('h2', 'site-search-result-heading');
  const title = el('span', 'site-search-result-label');
  title.textContent = label;
  const count = el('span', `site-search-result-count site-search-result-count--${engine}`);
  heading.append(title, count);
  const results = el('ul', `site-search-results site-search-results--${engine}`, {
    'aria-label': `${label} results`,
  });
  section.append(heading, results);
  return { section, results, count };
}

async function runSearch(ui, query) {
  const summary = ui.querySelector('.site-search-summary');
  const comparison = ui.querySelector('.site-search-comparison');
  const currentResults = ui.querySelector('.site-search-results--current');
  const fuzzyResultsList = ui.querySelector('.site-search-results--fuzzy');
  const currentCount = ui.querySelector('.site-search-result-count--current');
  const fuzzyCount = ui.querySelector('.site-search-result-count--fuzzy');
  const q = query.trim();
  ui.dataset.query = q;
  if (!q) {
    summary.replaceChildren();
    currentResults.replaceChildren();
    fuzzyResultsList.replaceChildren();
    comparison.hidden = true;
    return;
  }
  const terms = termsOf(q);
  const indexedRows = await loadIndex();
  const fuzzyPromise = searchFuzzy(indexedRows, q);
  const exactRows = rank(indexedRows, terms);
  const fuzzyRows = await fuzzyPromise;
  if (ui.dataset.query !== q) return; // a newer query superseded this one
  const div = document.createElement('div');
  div.className = 'site-search-summary-text';
  div.textContent = `Comparing search results for ${q}`;
  summary.replaceChildren(div);
  currentCount.textContent = `${exactRows.length} result${exactRows.length === 1 ? '' : 's'}`;
  fuzzyCount.textContent = `${fuzzyRows.length} result${fuzzyRows.length === 1 ? '' : 's'}`;
  currentResults.replaceChildren(...exactRows.map((row, i) => resultItem(row, terms, i)));
  fuzzyResultsList.replaceChildren(...fuzzyRows.map(({ document: row, matchedTerms }, i) => (
    resultItem(row, [...terms, ...matchedTerms], i)
  )));
  comparison.hidden = false;
  announce(`Current search: ${currentCount.textContent}. Fuzzy search: ${fuzzyCount.textContent}. Query: ${q}`);
}

function buildUi() {
  const ui = el('div', 'site-search-ui', { id: 'pagesearch' });
  const box = el('search', 'site-search-box', { 'aria-label': 'Search this site' });
  const label = el('label', 'site-search-sr', { for: 'site-search-input' });
  label.textContent = 'Search this site';
  const input = el('input', 'site-search-input', {
    id: 'site-search-input',
    type: 'search',
    placeholder: 'Search',
    autocomplete: 'off',
    autocapitalize: 'none',
    enterkeyhint: 'search',
    'aria-describedby': 'site-search-hint',
  });
  const hint = el('span', 'site-search-sr', { id: 'site-search-hint' });
  hint.textContent = 'Results will appear as you type';
  const clear = el('button', 'site-search-clear', { type: 'button', 'data-suppressed': '' });
  clear.textContent = 'Clear';
  let timer;
  const sync = () => {
    const url = new URL(window.location.href);
    if (input.value.trim()) url.searchParams.set('q', input.value.trim());
    else url.searchParams.delete('q');
    window.history.replaceState(window.history.state, '', url);
  };
  input.addEventListener('input', () => {
    clear.toggleAttribute('data-suppressed', !input.value);
    clearTimeout(timer);
    timer = setTimeout(() => {
      sync();
      runSearch(ui, input.value);
    }, 250);
  });
  clear.addEventListener('click', () => {
    input.value = '';
    clear.setAttribute('data-suppressed', '');
    clearTimeout(timer);
    sync();
    runSearch(ui, '');
    input.focus();
  });
  box.append(label, input, hint, clear);
  const summary = el('div', 'site-search-summary');
  const comparison = el('div', 'site-search-comparison', { hidden: '' });
  const current = resultSection('Current search', 'current');
  const fuzzy = resultSection('Fuzzy search', 'fuzzy');
  comparison.append(current.section, fuzzy.section);
  ui.append(box, summary, comparison);
  return ui;
}

// Keep result-count announcements available to screen readers.
function addAnnouncer() {
  if (document.querySelector('.site-search-announcer')) return;
  const wrap = el('div', 'site-search-announcer');
  ['polite', 'polite', 'assertive', 'assertive'].forEach((live) => {
    wrap.append(el('div', 'site-search-sr', {
      role: 'status', 'aria-live': live, 'aria-atomic': 'true',
    }));
  });
  document.body.append(wrap);
}

export default function decorate(block) {
  if (block.querySelector(':scope > .site-search-ui')) return;
  const nodes = collectNodes(block);
  const parts = [buildUi()];
  if (nodes.length) {
    const tips = el('aside', 'search-tips');
    tips.append(...nodes);
    parts.push(tips);
  }
  block.replaceChildren(...parts);
  addAnnouncer();
  const q = new URLSearchParams(window.location.search).get('q');
  if (q && q.trim()) {
    const ui = parts[0];
    const input = ui.querySelector('.site-search-input');
    input.value = q;
    ui.querySelector('.site-search-clear').removeAttribute('data-suppressed');
    runSearch(ui, q);
  }
}
