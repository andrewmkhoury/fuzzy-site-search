function rules(config) {
  try { return JSON.parse(config['fragment-rules'] || '[]'); } catch { return []; }
}

export default {
  async render(query, container, { config }) {
    const allowed = String(config['fragment-slots'] || '').split(',').map((slot) => slot.trim()).filter(Boolean);
    const normalized = query.toLocaleLowerCase();
    const rule = rules(config).find((candidate) => (candidate.terms || [])
      .some((term) => normalized.includes(term.toLocaleLowerCase())));
    if (!rule || !allowed.includes(rule.slot)) return;
    const source = [...document.querySelectorAll('[data-search-fragment]')].find((element) => element.dataset.searchFragment === rule.slot);
    if (!source) return;
    const clone = source.cloneNode(true);
    clone.hidden = false;
    container.prepend(clone);
  },
};
