import createTokenizer from './tokenizer.js';

/**
 * Load only the language-specific stop-word module needed by the search index.
 * @type {Record<string, () => Promise<{default: string}>>}
 */
const stopWordLoaders = {
  da: () => import('./stop-words/da.js'),
  de: () => import('./stop-words/de.js'),
  en: () => import('./stop-words/en.js'),
  es: () => import('./stop-words/es.js'),
  fr: () => import('./stop-words/fr.js'),
  it: () => import('./stop-words/it.js'),
  nl: () => import('./stop-words/nl.js'),
  no: () => import('./stop-words/no.js'),
  'pt-br': () => import('./stop-words/pt-br.js'),
  pt: () => import('./stop-words/pt.js'),
  ru: () => import('./stop-words/ru.js'),
  sv: () => import('./stop-words/sv.js'),
};

const stopWordsByLanguage = new Map();

/**
 * Load and normalize the bundled stop words for a locale.
 * @param {string} locale BCP 47 locale
 * @returns {Promise<Set<string>>} Normalized stop words
 */
export default function getStopWords(locale = 'en') {
  const [language, region] = String(locale).replace(/_/gu, '-').toLowerCase().split('-');
  let key = language;
  if (language === 'pt' && region === 'br') key = 'pt-br';
  if (language === 'nb') key = 'no';

  if (!stopWordLoaders[key]) return Promise.resolve(new Set());
  if (!stopWordsByLanguage.has(key)) {
    const tokenizer = createTokenizer(locale);
    const stopWords = stopWordLoaders[key]().then(({ default: words }) => new Set(
      tokenizer.tokenize(words).map(({ normalized }) => normalized),
    ));
    stopWordsByLanguage.set(key, stopWords);
  }
  return stopWordsByLanguage.get(key);
}
