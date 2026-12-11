import { sanitizeHtml } from '../../blocks/site-search/ui.js';

const $ = (id) => document.getElementById(id);

const state = {
  suggestions: [
    {
      terms: 'nurs, critical, icu',
      suggestion: 'Critical Care Nursing',
      badge: 'Program',
      html: '<strong>Critical Care Nursing</strong><small>Continuing Education &middot; Online</small>',
    },
    {
      terms: 'admit, apply',
      suggestion: 'Admissions & Requirements',
      badge: 'Guide',
      html: '<strong>Admissions &amp; Requirements</strong><small>Prerequisites &amp; deadlines</small>',
    },
  ],
  fragmentRules: [
    { terms: 'pricing, plans', slot: 'promo' },
  ],
};

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[ch]);
}

function buildConfigRows() {
  const rows = [];
  const addons = [];
  if ($('sc-use-worker').checked) {
    rows.push(['source', $('sc-source').value.trim() || '/query-index.json']);
  } else {
    rows.push(['client-enabled', 'false']);
  }

  if ($('sc-use-pagefind').checked) {
    addons.push('pagefind');
    const bundle = $('sc-pagefind-bundle').value.trim();
    if (bundle && bundle !== '/pagefind/pagefind.js') rows.push(['pagefind-bundle', bundle]);
    rows.push(['pagefind-limit', $('sc-pagefind-limit').value || '12']);
    const origin = $('sc-pagefind-origin').value.trim();
    if (origin && origin !== 'local') rows.push(['pagefind-origin', origin]);
  }

  if ($('sc-use-suggestions').checked) {
    addons.push('suggestions');
    const sheet = $('sc-suggestion-sheet').value.trim();
    if (sheet) rows.push(['suggestion-sheet', sheet]);
    const fields = $('sc-suggestion-fields').value.trim();
    if (fields) rows.push(['suggestion-fields', fields]);
    rows.push(['suggestion-limit', $('sc-suggestion-limit').value || '8']);
  }

  if ($('sc-use-fragments').checked) {
    addons.push('fragments');
    const slots = $('sc-fragment-slots').value.trim();
    if (slots) rows.push(['fragment-slots', slots]);
    const rules = state.fragmentRules
      .map((r) => ({
        terms: r.terms.split(',').map((t) => t.trim()).filter(Boolean),
        slot: r.slot.trim(),
      }))
      .filter((r) => r.terms.length && r.slot);
    if (rules.length) rows.push(['fragment-rules', JSON.stringify(rules)]);
  }

  if ($('sc-use-ui').checked) {
    const uiMod = $('sc-ui-module').value.trim();
    if (uiMod) rows.push(['ui-module', uiMod]);
    rows.push(['renderer', $('sc-renderer').value]);
  }

  rows.push(['pageSize', $('sc-page-size').value || '12']);
  if (addons.length) rows.unshift(['addons', addons.join(', ')]);
  return rows;
}

function buildBlockTableHtml(rows) {
  const blockName = $('sc-block-name').value;
  const body = rows
    .map(([k, v]) => `<tr><td>${escapeHtml(k)}</td><td>${escapeHtml(v)}</td></tr>`)
    .join('');
  return `<table><thead><tr><th colspan="2">${escapeHtml(blockName)}</th></tr></thead><tbody>${body}</tbody></table>`;
}

function buildBlockDivHtml(rows) {
  const cls = $('sc-block-name').value.toLowerCase().replace(/\s+/g, '-');
  const inner = rows
    .map(([k, v]) => `  <div><div>${escapeHtml(k)}</div><div>${escapeHtml(v)}</div></div>`)
    .join('\n');
  return `<div class="${cls}">\n${inner}\n</div>`;
}

function buildSheetJson() {
  const data = state.suggestions
    .filter((s) => s.suggestion.trim() || s.html.trim())
    .map((s) => ({
      terms: s.terms.trim(),
      suggestion: s.suggestion.trim(),
      badge: s.badge.trim(),
      html: s.html.trim(),
    }));
  return JSON.stringify({
    total: data.length,
    offset: 0,
    limit: data.length,
    ':type': 'sheet',
    data,
  }, null, 2);
}

function renderOutput() {
  $('sc-worker-fields').hidden = !$('sc-use-worker').checked;
  $('sc-pagefind-fields').hidden = !$('sc-use-pagefind').checked;
  $('sc-ui-fields').hidden = !$('sc-use-ui').checked;
  $('sc-suggestions-fields').hidden = !$('sc-use-suggestions').checked;
  $('sc-fragments-fields').hidden = !$('sc-use-fragments').checked;

  const rows = buildConfigRows();
  $('sc-table-preview').innerHTML = buildBlockTableHtml(rows);
  $('sc-json-preview').textContent = buildSheetJson();
}

function renderSuggestionRows() {
  const container = $('sc-suggestion-rows');
  container.innerHTML = state.suggestions.map((item, idx) => `
    <div class="sc-dyn-row is-suggestion" data-idx="${idx}">
      <label>Terms (comma-separated)
        <input type="text" data-field="terms" value="${escapeHtml(item.terms)}">
      </label>
      <label>Query Text (<code>suggestion</code>)
        <input type="text" data-field="suggestion" value="${escapeHtml(item.suggestion)}">
      </label>
      <label>Badge
        <input type="text" data-field="badge" value="${escapeHtml(item.badge)}">
      </label>
      <label class="sc-dyn-full">Custom HTML
        <input type="text" data-field="html" value="${escapeHtml(item.html)}">
      </label>
      <div class="sc-dyn-actions">
        <div class="sc-preview-pill">${sanitizeHtml(item.html || escapeHtml(item.suggestion))}</div>
        <button type="button" data-remove="suggestion" class="sc-btn-sm">Remove</button>
      </div>
    </div>`).join('');
}

function renderFragmentRows() {
  const container = $('sc-fragment-rows');
  container.innerHTML = state.fragmentRules.map((rule, idx) => `
    <div class="sc-dyn-row" data-idx="${idx}">
      <label>Terms
        <input type="text" data-rule-field="terms" value="${escapeHtml(rule.terms)}">
      </label>
      <label>Slot Name
        <input type="text" data-rule-field="slot" value="${escapeHtml(rule.slot)}">
      </label>
      <button type="button" data-remove="rule" class="sc-btn-sm">Remove</button>
    </div>`).join('');
}

function setStatus(message) {
  $('sc-copy-status').textContent = message;
  setTimeout(() => {
    if ($('sc-copy-status').textContent === message) $('sc-copy-status').textContent = '';
  }, 2500);
}

function applyPreset(name) {
  if (name === 'hybrid') {
    $('sc-use-worker').checked = true;
    $('sc-use-pagefind').checked = true;
    $('sc-use-suggestions').checked = true;
    $('sc-use-fragments').checked = false;
    $('sc-use-ui').checked = true;
    $('sc-pagefind-origin').value = 'local';
  } else if (name === 'full') {
    $('sc-use-worker').checked = true;
    $('sc-use-pagefind').checked = true;
    $('sc-use-suggestions').checked = true;
    $('sc-use-fragments').checked = true;
    $('sc-use-ui').checked = true;
  } else if (name === 'pagefind') {
    $('sc-use-worker').checked = false;
    $('sc-use-pagefind').checked = true;
    $('sc-use-suggestions').checked = true;
    $('sc-use-fragments').checked = false;
    $('sc-use-ui').checked = true;
    $('sc-pagefind-origin').value = 'https://www.example.com';
  }
  renderOutput();
}

document.addEventListener('input', (event) => {
  const { target } = event;
  const row = target.closest('[data-idx]');
  if (row && target.dataset.field) {
    const idx = Number(row.dataset.idx);
    state.suggestions[idx][target.dataset.field] = target.value;
    const pill = row.querySelector('.sc-preview-pill');
    const item = state.suggestions[idx];
    pill.innerHTML = sanitizeHtml(item.html || escapeHtml(item.suggestion));
  } else if (row && target.dataset.ruleField) {
    const idx = Number(row.dataset.idx);
    state.fragmentRules[idx][target.dataset.ruleField] = target.value;
  }
  renderOutput();
});

document.addEventListener('click', async (event) => {
  const preset = event.target.closest('[data-preset]');
  if (preset) {
    applyPreset(preset.dataset.preset);
    return;
  }
  const remove = event.target.closest('[data-remove]');
  if (remove) {
    const idx = Number(remove.closest('[data-idx]').dataset.idx);
    if (remove.dataset.remove === 'suggestion') {
      state.suggestions.splice(idx, 1);
      renderSuggestionRows();
    } else {
      state.fragmentRules.splice(idx, 1);
      renderFragmentRows();
    }
    renderOutput();
    return;
  }
  if (event.target.id === 'sc-add-suggestion') {
    state.suggestions.push({
      terms: '', suggestion: '', badge: '', html: '',
    });
    renderSuggestionRows();
    renderOutput();
  } else if (event.target.id === 'sc-add-rule') {
    state.fragmentRules.push({ terms: '', slot: 'promo' });
    renderFragmentRows();
    renderOutput();
  } else if (event.target.id === 'sc-copy-table') {
    const rows = buildConfigRows();
    const html = buildBlockTableHtml(rows);
    const text = rows.map(([k, v]) => `${k}\t${v}`).join('\n');
    if (window.ClipboardItem) {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([text], { type: 'text/plain' }),
        }),
      ]);
    } else {
      await navigator.clipboard.writeText(text);
    }
    setStatus('Copied formatted table for DA.live / Google Docs / Word.');
  } else if (event.target.id === 'sc-copy-html') {
    await navigator.clipboard.writeText(buildBlockDivHtml(buildConfigRows()));
    setStatus('Copied block HTML.');
  } else if (event.target.id === 'sc-copy-json') {
    await navigator.clipboard.writeText(buildSheetJson());
    setStatus('Copied search-suggestions.json.');
  } else if (event.target.id === 'sc-download-json') {
    const blob = new Blob([buildSheetJson()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'search-suggestions.json';
    a.click();
    URL.revokeObjectURL(a.href);
    setStatus('Downloaded search-suggestions.json.');
  }
});

renderSuggestionRows();
renderFragmentRows();
renderOutput();
