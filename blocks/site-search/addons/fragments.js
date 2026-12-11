import { loadFragment } from '../../fragment/fragment.js';
import { sanitizeHtml } from '../ui.js';

function rules(config) {
  try { return JSON.parse(config['fragment-rules'] || '[]'); } catch { return []; }
}

function wrapItem(node) {
  if (node.tagName === 'LI') return node;
  const item = document.createElement('li');
  item.className = 'search-result search-fragment';
  item.append(node);
  return item;
}

export default {
  async render(query, container, { config }) {
    const allowed = String(config['fragment-slots'] || '')
      .split(',')
      .map((slot) => slot.trim())
      .filter(Boolean);
    const normalized = query.toLocaleLowerCase();
    const rule = rules(config).find((candidate) => (candidate.terms || [])
      .some((term) => normalized.includes(term.toLocaleLowerCase())));
    if (!rule) return;

    if (rule.fragment && rule.fragment.startsWith('/') && !rule.fragment.startsWith('//')) {
      const fragment = await loadFragment(rule.fragment).catch(() => null);
      if (fragment) container.prepend(wrapItem(fragment));
      return;
    }

    if (rule.html) {
      const div = document.createElement('div');
      div.className = 'search-fragment-html';
      div.innerHTML = sanitizeHtml(rule.html);
      container.prepend(wrapItem(div));
      return;
    }

    if (!allowed.includes(rule.slot)) return;
    const source = [...document.querySelectorAll('[data-search-fragment]')]
      .find((element) => element.dataset.searchFragment === rule.slot);
    if (!source) return;
    const clone = source.cloneNode(true);
    clone.hidden = false;
    container.prepend(wrapItem(clone));
  },
};
