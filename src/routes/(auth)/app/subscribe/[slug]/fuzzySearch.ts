
/**
 * Lean fuzzy search index.
 *
 * Pipeline: normalize once -> inverted token/trigram candidate generation ->
 * cheap upper-bound ranking -> bounded OSA edit distance on a shortlist.
 *
 * The expensive edit-distance calculation is never run against the full corpus.
 */

export interface FuzzyRecord<T> {
  id: string;
  text: string;
  data: T;
}

export interface SearchHit<T> {
  record: FuzzyRecord<T>;
  score: number;
}

export interface FuzzyWeights {
  edit: number;
  token: number;
  trigram: number;
  prefix: number;
  length: number;
}

export interface FuzzyOptions {
  threshold: number;
  maxResults: number;
  maxCandidates: number;
  maxEditCandidates: number;
  maxQueryGrams: number;
  maxPostingsPerGram: number;
  maxPostingsPerToken: number;
  maxEditDistance: number;
  weights: FuzzyWeights;
}

const DEFAULTS: FuzzyOptions = {
  threshold: 0.5,
  maxResults: 10,
  maxCandidates: 500,
  maxEditCandidates: 48,
  maxQueryGrams: 12,
  maxPostingsPerGram: 5000,
  maxPostingsPerToken: 4000,
  maxEditDistance: 12,
  weights: {
    edit: 0.45,
    token: 0.25,
    trigram: 0.20,
    prefix: 0.05,
    length: 0.05,
  },
};

interface PreparedRecord<T> {
  index: number;
  source: FuzzyRecord<T>;
  norm: string;
  compact: string;
  tokens: string[];
  tokenSet: Set<string>;
  grams: string[];
  gramSet: Set<string>;
  len: number;
}

export function normalizeText(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function tokenize(value: string): string[] {
  return value ? value.split(' ').filter(Boolean) : [];
}

function makeGrams(value: string): string[] {
  const compact = value.replace(/ /g, '');
  if (!compact) return [];
  if (compact.length < 3) return [compact];

  const padded = `^${compact}$`;
  const grams = new Set<string>();
  for (let i = 0; i + 2 < padded.length; i++) {
    grams.add(padded.slice(i, i + 3));
  }
  return Array.from(grams);
}

/**
 * Banded optimal-string-alignment distance.
 *
 * A cell outside the band cannot produce a result <= maxDistance, so it is
 * never computed. The function returns maxDistance + 1 when the true distance
 * is larger than the cutoff.
 */
export function boundedOSA(a: string, b: string, maxDistance: number): number {
  const m = a.length;
  const n = b.length;

  if (Math.abs(m - n) > maxDistance) return maxDistance + 1;
  if (a === b) return 0;
  if (m === 0) return n <= maxDistance ? n : maxDistance + 1;
  if (n === 0) return m <= maxDistance ? m : maxDistance + 1;

  const inf = maxDistance + 1;
  let prevPrev = new Array<number>(n + 1).fill(inf);
  let prev = new Array<number>(n + 1).fill(inf);
  let curr = new Array<number>(n + 1).fill(inf);

  for (let j = 0; j <= Math.min(n, maxDistance); j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr.fill(inf);
    const start = Math.max(1, i - maxDistance);
    const end = Math.min(n, i + maxDistance);
    if (i <= maxDistance) curr[0] = i;

    let rowMin = curr[0];

    for (let j = start; j <= end; j++) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      let value = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);

      if (
        i > 1 &&
        j > 1 &&
        a.charCodeAt(i - 1) === b.charCodeAt(j - 2) &&
        a.charCodeAt(i - 2) === b.charCodeAt(j - 1)
      ) {
        value = Math.min(value, prevPrev[j - 2] + 1);
      }

      curr[j] = value;
      if (value < rowMin) rowMin = value;
    }

    if (rowMin > maxDistance) return maxDistance + 1;

    const swap = prevPrev;
    prevPrev = prev;
    prev = curr;
    curr = swap;
  }

  return prev[n] <= maxDistance ? prev[n] : maxDistance + 1;
}

export type FuzzyOptionsInput = Omit<Partial<FuzzyOptions>, 'weights'> & {
  weights?: Partial<FuzzyWeights>;
};

export class FuzzyIndex<T> {
  private readonly options: FuzzyOptions;
  private readonly records: PreparedRecord<T>[] = [];
  private readonly tokenIndex = new Map<string, number[]>();
  private readonly gramIndex = new Map<string, number[]>();
  private readonly lengthBuckets = new Map<number, number[]>();
  private readonly gramIdf = new Map<string, number>();

  public lastCandidateCount = 0;

  constructor(records: FuzzyRecord<T>[], options: FuzzyOptionsInput = {}) {
    this.options = {
      ...DEFAULTS,
      ...options,
      weights: { ...DEFAULTS.weights, ...(options.weights ?? {}) },
    };
    this.build(records);
  }

  private build(records: FuzzyRecord<T>[]): void {
    for (let index = 0; index < records.length; index++) {
      const source = records[index];
      const norm = normalizeText(source.text);
      const tokens = tokenize(norm);
      const compact = norm.replace(/ /g, '');
      const grams = makeGrams(norm);

      const prepared: PreparedRecord<T> = {
        index,
        source,
        norm,
        compact,
        tokens,
        tokenSet: new Set(tokens),
        grams,
        gramSet: new Set(grams),
        len: compact.length,
      };

      this.records.push(prepared);

      for (const token of prepared.tokenSet) {
        this.push(this.tokenIndex, token, index);
      }
      for (const gram of grams) {
        this.push(this.gramIndex, gram, index);
      }
      this.push(this.lengthBuckets, prepared.len, index);
    }

    for (const [gram, postings] of this.gramIndex) {
      this.gramIdf.set(gram, Math.log(1 + this.records.length / (1 + postings.length)));
    }
  }

  private push<K>(map: Map<K, number[]>, key: K, value: number): void {
    const list = map.get(key);
    if (list) list.push(value);
    else map.set(key, [value]);
  }

  public search(query: string): SearchHit<T>[] {
    const norm = normalizeText(query);
    if (!norm) return [];

    const queryTokens = tokenize(norm);
    const queryTokenSet = new Set(queryTokens);
    const queryGrams = makeGrams(norm);
    const queryGramSet = new Set(queryGrams);
    const queryCompact = norm.replace(/ /g, '');
    const candidateScores = new Map<number, number>();

    const addCandidate = (id: number, score: number): void => {
      candidateScores.set(id, (candidateScores.get(id) ?? 0) + score);
    };

    for (const token of queryTokenSet) {
      const postings = this.tokenIndex.get(token);
      if (postings && postings.length <= this.options.maxPostingsPerToken) {
        const weight = 2.5 + Math.log(1 + this.records.length / (1 + postings.length));
        for (const id of postings) addCandidate(id, weight);
      }
    }

    const rankedGrams = queryGrams
      .map((gram): [string, number] => [gram, this.gramIdf.get(gram) ?? 0])
      .sort((a, b) => b[1] - a[1])
      .slice(0, this.options.maxQueryGrams);

    for (const [gram, idf] of rankedGrams) {
      const postings = this.gramIndex.get(gram);
      if (!postings || postings.length > this.options.maxPostingsPerGram) continue;
      for (const id of postings) addCandidate(id, idf);
    }

    if (candidateScores.size < 30) {
      const maxLengthDiff = Math.max(
        2,
        Math.floor((1 - this.options.threshold) * queryCompact.length) + 2,
      );
      for (let diff = 0; diff <= maxLengthDiff && candidateScores.size < 300; diff++) {
        for (const len of [queryCompact.length - diff, queryCompact.length + diff]) {
          const bucket = this.lengthBuckets.get(len);
          if (!bucket) continue;
          for (const id of bucket) {
            if (candidateScores.size >= 300) break;
            if (!candidateScores.has(id)) candidateScores.set(id, 0.01);
          }
        }
      }
    }

    const candidates = Array.from(candidateScores.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, this.options.maxCandidates);
    this.lastCandidateCount = candidates.length;

    const cheap: Array<{
      id: number;
      cheapScore: number;
      tokenJaccard: number;
      trigramDice: number;
      lengthSimilarity: number;
      prefixBonus: number;
    }> = [];

    for (const [id, candidateScore] of candidates) {
      const record = this.records[id];

      let tokenIntersection = 0;
      for (const token of queryTokenSet) {
        if (record.tokenSet.has(token)) tokenIntersection++;
      }
      const tokenUnion = queryTokenSet.size + record.tokenSet.size - tokenIntersection;
      const tokenJaccard = tokenUnion > 0 ? tokenIntersection / tokenUnion : 0;

      let gramIntersection = 0;
      for (const gram of queryGramSet) {
        if (record.gramSet.has(gram)) gramIntersection++;
      }
      const gramDenominator = queryGramSet.size + record.grams.length;
      const trigramDice = gramDenominator > 0 ? (2 * gramIntersection) / gramDenominator : 0;

      const lengthSimilarity =
        1 - Math.abs(queryCompact.length - record.len) / Math.max(queryCompact.length, record.len, 1);

      const prefixBonus = this.hasPrefixMatch(queryTokens, record.tokens);
      const cheapScore =
        0.40 * tokenJaccard +
        0.40 * trigramDice +
        0.15 * lengthSimilarity +
        0.05 * prefixBonus +
        Math.min(0.05, candidateScore * 1e-4);

      cheap.push({
        id,
        cheapScore,
        tokenJaccard,
        trigramDice,
        lengthSimilarity,
        prefixBonus,
      });
    }

    cheap.sort((a, b) => b.cheapScore - a.cheapScore);
    const shortlist = cheap.slice(0, this.options.maxEditCandidates);
    const weights = this.options.weights;
    const results: SearchHit<T>[] = [];

    for (const candidate of shortlist) {
      const record = this.records[candidate.id];
      const maxLength = Math.max(queryCompact.length, record.len, 1);
      const maxDistance = Math.min(
        this.options.maxEditDistance,
        Math.floor((1 - this.options.threshold) * maxLength) + 1,
      );

      const distance = boundedOSA(queryCompact, record.compact, maxDistance);
      if (distance > maxDistance) continue;

      const editSimilarity = 1 - distance / maxLength;
      const score =
        weights.edit * editSimilarity +
        weights.token * candidate.tokenJaccard +
        weights.trigram * candidate.trigramDice +
        weights.prefix * candidate.prefixBonus +
        weights.length * candidate.lengthSimilarity;

      if (score >= this.options.threshold) {
        results.push({ record: record.source, score });
      }
    }

    results.sort(
      (a, b) =>
        b.score - a.score ||
        a.record.text.length - b.record.text.length ||
        a.record.id.localeCompare(b.record.id),
    );

    return results.slice(0, this.options.maxResults);
  }

  private hasPrefixMatch(queryTokens: string[], recordTokens: string[]): number {
    for (const a of queryTokens) {
      for (const b of recordTokens) {
        if (a.length >= 3 && b.length >= 3 && (a.startsWith(b) || b.startsWith(a))) {
          return 1;
        }
      }
    }
    return 0;
  }
}
