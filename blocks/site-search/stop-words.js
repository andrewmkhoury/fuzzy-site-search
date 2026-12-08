const stopWordLoaders = {
  da: () => import('./stop-words/da.js'),
  de: () => import('./stop-words/de.js'),
  en: () => import('./stop-words/en.js'),
  es: () => import('./stop-words/es.js'),
  fr: () => import('./stop-words/fr.js'),
  it: () => import('./stop-words/it.js'),
  nl: () => import('./stop-words/nl.js'),
  no: () => import('./stop-words/no.js'),
  pt: () => import('./stop-words/pt.js'),
  'pt-br': () => import('./stop-words/pt-br.js'),
  ru: () => import('./stop-words/ru.js'),
  sv: () => import('./stop-words/sv.js'),
};

const loadedStopWords = new Map();

/**
 * Load only the stop-word list for the requested locale.
 * @param {string} locale BCP 47 locale
 * @returns {Promise<Set<string>>} Normalized stop words for the locale
 */
// eslint-disable-next-line import/prefer-default-export -- Shared by the core and worker.
export function getStopWords(locale = 'en') {
  const [language, region] = String(locale).replace(/_/gu, '-').toLowerCase().split('-');
  let key = language;
  if (language === 'pt' && region === 'br') key = 'pt-br';
  if (language === 'nb') key = 'no';

  if (!loadedStopWords.has(key)) {
    const load = stopWordLoaders[key];
    loadedStopWords.set(key, load
      ? load().then(({ default: words }) => new Set(words))
      : Promise.resolve(new Set()));
  }
  return loadedStopWords.get(key);
}
