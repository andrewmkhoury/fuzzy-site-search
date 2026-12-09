/**
 * @callback TokenVisitor
 * @param {string} text Original form of the token
 * @param {string} normalized Normalized form of the token
 * @returns {void}
 *
 * @typedef {object} Tokenizer
 * @property {(value: string) => Array<{text: string, normalized: string}>} tokenize
 * @property {(value: string, visit: TokenVisitor) => void} forEachToken
 */

/**
 * Create the locale-aware tokenizer used by both search queries and stop words.
 * @param {string} locale Content locale
 * @param {Set<string>} [stopWords] Normalized stop words to omit
 * @returns {Tokenizer}
 */
export default function createTokenizer(locale, stopWords = new Set()) {
  const segmenter = new Intl.Segmenter(locale, { granularity: 'word' });

  /**
   * Visit normalized word tokens without materializing intermediate arrays.
   * @param {string} value Text to tokenize
   * @param {(text: string, normalized: string) => void} visit Token callback
   * @returns {void}
   */
  function forEachToken(value, visit) {
    const text = String(value ?? '');
    [...segmenter.segment(text)].filter((segment) => segment.isWordLike).forEach((segment) => {
      const word = segment.segment;
      const normalized = word
        .normalize('NFKD')
        .replace(/\p{M}/gu, '')
        .toLowerCase();
      if (!stopWords.has(normalized)) {
        visit(word, normalized);
      }
    });
  }

  /**
   * Split text into searchable words while retaining their original spelling.
   * @param {string} value Text to tokenize
   * @returns {Array<{ text: string, normalized: string }>}
   */
  function tokenize(value) {
    const tokens = [];
    forEachToken(value, (text, normalized) => {
      tokens.push({ text, normalized });
    });
    return tokens;
  }

  return { tokenize, forEachToken };
}
