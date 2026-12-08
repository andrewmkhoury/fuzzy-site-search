/* eslint-disable max-classes-per-file */

/**
 * Calculate restricted Damerau-Levenshtein distance (adjacent transpositions
 * count as one edit). Distances above maxDistance are capped at maxDistance + 1.
 * @param {string} first First token
 * @param {string} second Second token
 * @param {number} maxDistance Maximum useful distance
 * @returns {number} Edit distance, capped above maxDistance
 */
function damerauLevenshtein(first, second, maxDistance = Infinity) {
  if (Math.abs(first.length - second.length) > maxDistance) {
    return maxDistance + 1;
  }

  const cap = maxDistance + 1;
  let previousPrevious = Array(second.length + 1).fill(cap);
  let previous = Array(second.length + 1).fill(cap);
  for (let j = 0; j <= second.length && j <= maxDistance; j += 1) {
    previous[j] = j;
  }

  for (let i = 1; i <= first.length; i += 1) {
    const current = Array(second.length + 1).fill(cap);
    if (i <= maxDistance) current[0] = i;
    const start = Math.max(1, i - maxDistance);
    const end = Math.min(second.length, i + maxDistance);
    let rowMin = current[0];

    for (let j = start; j <= end; j += 1) {
      const substitutionCost = first[i - 1] === second[j - 1] ? 0 : 1;
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + substitutionCost,
      );

      if (
        i > 1
        && j > 1
        && first[i - 1] === second[j - 2]
        && first[i - 2] === second[j - 1]
      ) {
        current[j] = Math.min(current[j], previousPrevious[j - 2] + 1);
      }
      rowMin = Math.min(rowMin, current[j]);
    }

    if (rowMin > maxDistance) return cap;
    previousPrevious = previous;
    previous = current;
  }

  return Math.min(previous[second.length], cap);
}

const getTokenizer = (locale, stopWords) => {
  const segmenter = new Intl.Segmenter(locale, { granularity: 'word' });

  /**
   * Visit normalized word tokens without materializing intermediate arrays.
   * @param {string} value Text to tokenize
   * @param {(text: string, normalized: string) => void} visit Token callback
   * @returns {void}
   */
  function forEachToken(value, visit) {
    const text = String(value ?? '');
    // Iterate once; spreading Segmenter results creates a large intermediate array.
    // eslint-disable-next-line no-restricted-syntax
    for (const segment of segmenter.segment(text)) {
      if (segment.isWordLike) {
        const word = segment.segment;
        const normalized = word
          .normalize('NFKD')
          .replace(/\p{M}/gu, '')
          .toLowerCase();
        if (!stopWords.has(normalized)) visit(word, normalized);
      }
    }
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
};

/**
 * @typedef {object} Token
 * @property {string} text Original form of the token
 * @property {string} normalized Normalized form of the token
 *
 * @typedef {object} Term
 * @property {string} normalized Normalized indexed token
 * @property {number} documentFrequency Number of documents containing the term
 * @property {number[]} postings Flat document-index/token-index/frequency triples
 *
 * @typedef {object} Field
 * @property {string} name Field name
 * @property {number} [weight] Field weight
 * @property {(document: object) => string} [get] Optional field value selector
 *
 * @typedef {object} IndexConfig
 * @property {Array<Field>} fields List of fields to index
 * @property {string} locale Content locale for the index
 * @property {Set<string>} stopWords Locale stop words to omit from the index
 * @property {string[]} skipFields List of fields to skip
 * @property {string} [endpoint] Optional endpoint for fetching search data
 *
 * @typedef {object} FieldMatch
 * @property {Field} field
 * @property {Token} query Original query token
 * @property {'exact'|'prefix'|'fuzzy'} type Match type
 * @property {number} quality Match quality score
 * @property {number} score Weighted score
 * @property {number} tokenIndex Index of the token within the document
 *
 * @typedef {Omit<FieldMatch, 'quality' | 'tokenIndex'>} ResultMatch
 *
 * @typedef {object} Candidate
 * @property {'exact'|'prefix'|'fuzzy'} type Match type
 * @property {number} quality Match quality score
 * @property {Token} query Original query token for the candidate match
 * @property {Term} term The indexed token that matches the query token
 *
 * @typedef {object} SearchResult
 * @property {object} document The original document object
 * @property {number} documentIndex Document index
 * @property {number} score Weighted score for the document
 * @property {number} matchedCount Number of query tokens matched by the document
 * @property {Array<ResultMatch>} matches Field matches for the document
 *
 * @callback TokenVisitor
 * @param {string} text
 * @param {string} normalized
 * @returns {void}
 *
 * @typedef {object} Tokenizer
 * @property {(value: string) => Array<Token>} tokenize
 * @property {(value: string, callback: TokenVisitor) => void} forEachToken
 */

class FieldIndex {
  /**
   * @type {Map<string, Term>}
   */
  #terms = new Map();

  /**
   * @type {Map<number, Array<Term>>}
   */
  #lengths = new Map();

  #documentLengths = [];

  #totalDocumentLength = 0;

  /**
   * @type {Tokenizer}
   */
  #tokenize;

  #get;

  /**
   *
   * @param {Field} field Field definition object containing name and optional weight
   * @param {Tokenizer} tokenizer the tokenizer instance for tokenization
   */
  constructor({ name, weight = 1, get }, tokenizer) {
    this.name = name;
    this.weight = weight;
    this.#tokenize = tokenizer;
    this.#get = get;
  }

  /**
   * Keep the best token match for a document within one query token and field.
   * @param {Map<number, FieldMatch>} fieldMatches Document matches
   * @param {Candidate} candidate
   * @param {number} documentIndex Document index
   * @param {number} tokenIndex Token position within the field
   * @param {number} termFrequency Term occurrences in the document field
   */
  #addFieldMatch(fieldMatches, candidate, documentIndex, tokenIndex, termFrequency) {
    const documentCount = this.#documentLengths.length;
    const averageDocumentLength = this.#totalDocumentLength / documentCount || 1;
    const documentLength = this.#documentLengths[documentIndex];
    const { documentFrequency } = candidate.term;
    const inverseDocumentFrequency = Math.log1p(
      (documentCount - documentFrequency + 0.5) / (documentFrequency + 0.5),
    );
    const k1 = 1.2;
    const b = 0.75;
    const lengthNormalization = 1 - b + (b * (documentLength / averageDocumentLength));
    const normalizedFrequency = (termFrequency * (k1 + 1))
      / (termFrequency + (k1 * lengthNormalization));
    const score = inverseDocumentFrequency
      * normalizedFrequency
      * (candidate.quality / 100)
      * this.weight;
    const current = fieldMatches.get(documentIndex);
    if (
      !current
      || score > current.score
      || (score === current.score && tokenIndex < current.tokenIndex)
    ) {
      fieldMatches.set(documentIndex, {
        ...candidate,
        field: {
          name: this.name,
          weight: this.weight,
        },
        tokenIndex,
        score,
      });
    }
  }

  /**
   * Classify a direct token match, ordered by relevance quality.
   * @param {Token} queryToken Prepared query token
   * @param {Term} candidate Indexed term
   * @returns {{type: string, quality: number}|null} Match classification
   */
  static #classifyTerm(queryToken, candidate) {
    if (candidate.normalized === queryToken.normalized) {
      return { type: 'exact', quality: 100 };
    }
    if (queryToken.normalized.length === 2) {
      return null;
    }
    if (candidate.normalized.startsWith(queryToken.normalized)) {
      return { type: 'prefix', quality: 85 };
    }
    return null;
  }

  /**
  * Add one document's tokens to this field index
  * @param {object} document Search document
  * @param {number} documentIndex Index of the document being appended
  */
  addDocument(document, documentIndex) {
    let tokenIndex = 0;
    const value = this.#get ? this.#get(document) : document[this.name];
    this.#tokenize.forEachToken(value, (_text, normalized) => {
      let term = this.#terms.get(normalized);
      if (!term) {
        term = { normalized, documentFrequency: 0, postings: [] };
        this.#terms.set(normalized, term);
        const { length } = term.normalized;
        if (!this.#lengths.has(length)) this.#lengths.set(length, []);
        this.#lengths.get(length).push(term);
      }

      const lastPosting = term.postings.length - 3;
      if (lastPosting >= 0 && term.postings[lastPosting] === documentIndex) {
        term.postings[lastPosting + 2] += 1;
      } else {
        term.documentFrequency += 1;
        term.postings.push(documentIndex, tokenIndex, 1);
      }
      tokenIndex += 1;
    });
    this.#documentLengths[documentIndex] = tokenIndex;
    this.#totalDocumentLength += tokenIndex;
  }

  /**
   * Find direct and fuzzy postings for one query token in a field.
   * @param {Token} query Prepared query token
   * @returns {Map<number, FieldMatch>} Best match by document index
   */
  findMatches(query) {
    const { normalized } = query;
    /**
     * @type {Map<number, FieldMatch>}
     */
    const fieldMatches = new Map();
    /**
     * @type {Set<string>}
     */
    const directTerms = new Set();

    this.#terms.forEach((term) => {
      const match = FieldIndex.#classifyTerm(query, term);
      if (!match) {
        return;
      }
      directTerms.add(term.normalized);
      const candidate = { ...match, query, term };
      for (let i = 0; i < term.postings.length; i += 3) {
        this.#addFieldMatch(
          fieldMatches,
          candidate,
          term.postings[i],
          term.postings[i + 1],
          term.postings[i + 2],
        );
      }
    });

    const { length } = normalized;
    if (length >= 3) {
      const maxDistance = length >= 8 ? 2 : 1;
      for (let candidateLength = Math.max(3, length - maxDistance);
        candidateLength <= length + maxDistance;
        candidateLength += 1) {
        (this.#lengths.get(candidateLength) || []).forEach((term) => {
          if (directTerms.has(term.normalized)) {
            return;
          }
          const distance = damerauLevenshtein(normalized, term.normalized, maxDistance);
          if (distance > maxDistance) {
            return;
          }
          const fuzzyMatch = {
            query, term, type: 'fuzzy', quality: 50 - (distance * 10),
          };
          for (let i = 0; i < term.postings.length; i += 3) {
            const documentIndex = term.postings[i];
            // Fuzzy matching is a per-document fallback after all direct matches.
            if (!fieldMatches.has(documentIndex)) {
              this.#addFieldMatch(
                fieldMatches,
                fuzzyMatch,
                documentIndex,
                term.postings[i + 1],
                term.postings[i + 2],
              );
            }
          }
        });
      }
    }

    return fieldMatches;
  }
}

/**
 * An inverted index mapping terms to documents with fuzzy matching
 */
// eslint-disable-next-line import/prefer-default-export -- Preserve the named SearchIndex API.
export class SearchIndex {
  #documents = [];

  /**
   * @type {Record<string, FieldIndex}}
   */
  #index;

  #tokenizer;

  /**
   * @param {IndexConfig} [config] Initialization dependencies and search options
   */
  constructor({
    fields = [],
    locale = 'en',
    stopWords = new Set(),
  } = {}) {
    this.#tokenizer = getTokenizer(locale, stopWords);
    this.#index = {};
    fields.forEach((field) => {
      this.#index[field.name] = new FieldIndex(field, this.#tokenizer);
    });
  }

  /**
   * Add one document's tokens to the index
   * @param {object} document Search document
   */
  addDocument(document) {
    const documentIndex = this.#documents.length;
    this.#documents.push(document);
    Object.values(this.#index).forEach((fieldIndex) => (
      fieldIndex.addDocument(document, documentIndex)
    ));
  }

  search(query) {
    const queryTokens = this.#tokenizer.tokenize(query)
      .filter(({ normalized }) => normalized.length > 1);
    if (!queryTokens.length) {
      return [];
    }

    /**
     * @type {Map<number, SearchResult>} Results mapped by document index
     */
    const results = new Map();
    queryTokens.forEach((queryToken) => {
      /**
       * @type {Map<number, SearchResult>}
       */
      const bestByDocument = new Map();
      Object.values(this.#index).forEach((fieldIndex) => {
        const fieldMatches = fieldIndex.findMatches(queryToken);
        fieldMatches.forEach((match, documentIndex) => {
          const weightedMatch = { ...match };
          delete weightedMatch.quality;
          delete weightedMatch.tokenIndex;
          const current = bestByDocument.get(documentIndex);
          if (!current || weightedMatch.score > current.score) {
            bestByDocument.set(documentIndex, weightedMatch);
          }
        });
      });

      bestByDocument.forEach((match, documentIndex) => {
        let result = results.get(documentIndex);
        if (!result) {
          result = {
            document: this.#documents[documentIndex],
            documentIndex,
            score: 0,
            matchedCount: 0,
            matches: [],
          };
          results.set(documentIndex, result);
        }
        result.matchedCount += 1;
        result.score += match.score;
        result.matches.push(match);
      });
    });

    return [...results.values()]
      .sort((first, second) => (
        second.score - first.score
        || second.matchedCount - first.matchedCount
        || first.documentIndex - second.documentIndex
      ))
      .map(({ documentIndex, ...result }) => result);
  }
}
