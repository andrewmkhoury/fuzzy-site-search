import { loadBlock } from '../../scripts/aem.js';

/**
 * Choose the heading level for the comparison panels based on page content.
 * @param {Element} block Comparison block
 * @returns {string} Heading element name
 */
function findNextHeading(block) {
  let precedingEl = block.parentElement.previousElement || block.parentElement.parentElement;
  let headingTag = 'H2';

  while (precedingEl) {
    const lastHeading = [...precedingEl.querySelectorAll('h1, h2, h3, h4, h5, h6')].pop();
    if (lastHeading) {
      const level = Number.parseInt(lastHeading.nodeName[1], 10);
      headingTag = `H${Math.min(level + 1, 6)}`;
      break;
    }
    precedingEl = precedingEl.previousElement || precedingEl.parentElement;
  }

  return headingTag;
}

/**
 * Find the shared query-index source authored in the comparison block.
 * @param {Element} block Comparison block
 * @returns {string|undefined} Query-index URL
 */
function findSource(block) {
  const sourceRow = [...block.children].find((row) => (
    row.firstElementChild?.textContent.trim().toLowerCase() !== 'search configuration'
    && row.querySelector('a[href]')
  ));
  const sourceLink = sourceRow?.querySelector('a[href]') || block.querySelector('a[href]');
  return sourceLink?.href;
}

/**
 * Create an existing search block for the comparison and optionally pass its source.
 * @param {string} name Existing block name
 * @param {string|undefined} source Query-index URL
 * @returns {HTMLDivElement} Search block element
 */
function createSearchBlock(name, source) {
  const searchBlock = document.createElement('div');
  searchBlock.className = `${name} block`;
  searchBlock.dataset.blockName = name;
  searchBlock.dataset.blockStatus = 'initialized';

  if (source) {
    const row = document.createElement('div');
    const cell = document.createElement('div');
    const link = document.createElement('a');
    link.href = source;
    link.textContent = source;
    cell.append(link);
    row.append(cell);
    searchBlock.append(row);
  }

  return searchBlock;
}

/**
 * Create a panel containing one of the existing search blocks.
 * @param {string} name Existing block name
 * @param {string} label Panel label
 * @param {string} headingTag Heading element name
 * @param {string|undefined} source Query-index URL
 * @returns {{panel: HTMLElement, searchBlock: HTMLDivElement}} Panel and search block
 */
function createPanel(name, label, headingTag, source) {
  const panel = document.createElement('section');
  panel.className = 'search-comparison-panel';

  const heading = document.createElement(headingTag);
  heading.className = 'search-comparison-heading';
  heading.textContent = label;

  const searchBlock = createSearchBlock(name, source);
  panel.append(heading, searchBlock);

  return { panel, searchBlock };
}

/**
 * Forward the shared query to the hidden input in the fuzzy-search block.
 * @param {HTMLInputElement} sharedInput Visible default-search input
 * @param {HTMLInputElement} fuzzyInput Fuzzy-search input
 * @returns {void}
 */
function syncSearchInputs(sharedInput, fuzzyInput) {
  sharedInput.addEventListener('input', () => {
    if (fuzzyInput.value === sharedInput.value) return;
    fuzzyInput.value = sharedInput.value;
    fuzzyInput.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/**
 * Decorate the comparison and load both existing search blocks unchanged.
 * @param {Element} block Comparison block
 * @returns {Promise<void>}
 */
export default async function decorate(block) {
  const headingTag = findNextHeading(block);
  const source = findSource(block);
  block.innerHTML = '';

  const query = document.createElement('div');
  query.className = 'search-comparison-query search';

  const panels = document.createElement('div');
  panels.className = 'search-comparison-panels';

  const defaultPanel = createPanel('search', 'Default search', headingTag, source);
  const fuzzyPanel = createPanel('site-search', 'Fuzzy search', headingTag, source);
  panels.append(defaultPanel.panel, fuzzyPanel.panel);
  block.append(query, panels);

  await Promise.all([
    loadBlock(defaultPanel.searchBlock),
    loadBlock(fuzzyPanel.searchBlock),
  ]);

  const sharedBox = defaultPanel.searchBlock.querySelector('.search-box');
  const sharedInput = sharedBox?.querySelector('.search-input');
  const fuzzyBox = fuzzyPanel.searchBlock.querySelector('.search-box');
  const fuzzyInput = fuzzyBox?.querySelector('.search-input');

  if (sharedBox && sharedInput && fuzzyBox && fuzzyInput) {
    query.append(sharedBox);
    fuzzyBox.hidden = true;
    syncSearchInputs(sharedInput, fuzzyInput);
  }
}
