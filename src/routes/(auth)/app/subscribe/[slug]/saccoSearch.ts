/**
 * Hybrid sacco search. Three stages, results merged by best score per record.
 *
 *  A. Exact substring (what page.ts did). Score 1.
 *  B. Token match. Each query token matches record tokens exactly, as a prefix, or within a
 *     small edit distance. Handles partial words, single-word typos and word order.
 *  C. FuzzyIndex (fuzzySearch.ts). Handles whole-name typos, missing spaces and long queries.
 */
import { FuzzyIndex, boundedOSA, normalizeText } from './fuzzySearch';

export interface SaccoSearchHit<T> {
  item: T;
  score: number;
}

export interface SaccoSearchOptions {
  /** Lowest score stage C can return. Lower values widen stage C and slow it down. */
  fuzzyFloor?: number;
  /** Stage B skips vocabulary tokens that appear in more records than this, such as "sacco". */
  maxPostingsPerToken?: number;
  /** Stage B scores at most this many candidate records. */
  maxTokenCandidates?: number;
}

export interface SaccoRecord {
  sacco_company: string
  routes: string
}

interface RawSaccoDataset {
  "First Column": Record<string, string>
  "Last Column": Record<string, string>
}


interface Row<T> {
  item: T;
  lower: string;
  norm: string;
  compact: string;
  /** Offsets in `compact` where each token begins. */
  starts: Set<number>;
  tokens: string[];
}

const MIN_TOKEN_SIM = 0.6;
const PREFIX_SIM = 0.85;
const COMPACT_SUBSTRING_SCORE = 0.95;
const COMPACT_MIN_LENGTH = 3;


export function parseSaccoDataset(raw: unknown): SaccoRecord[] {
  const data = raw as RawSaccoDataset | undefined
  const firstCol = data?.["First Column"]
  const lastCol = data?.["Last Column"]
  if (!firstCol || !lastCol) return []

  const clean = (val?: string) =>
    (val ?? "")
      .replace(/\s*\n+\s*/g, " ")
      .replace(/\s+/g, " ")
      .trim()

  const records: SaccoRecord[] = []

  for (const [key, rawName] of Object.entries(firstCol)) {
    const name = clean(rawName)
    if (!name || name.toUpperCase() === "SACCO/COMPANY") continue

    const rawRoute = clean(lastCol[key])
    const routes = rawRoute.toUpperCase() === "ROUTE" ? "" : rawRoute

    records.push({ sacco_company: name, routes })
  }

  return records
}

function tokenStarts(tokens: string[]): Set<number> {
  const out = new Set<number>();
  let offset = 0;
  for (const t of tokens) {
    out.add(offset);
    offset += t.length;
  }
  return out;
}

function allowedEdits(len: number): number {
  return len <= 3 ? 0 : len <= 5 ? 1 : 2;
}

function tokenSim(q: string, r: string): number {
  if (q === r) return 1;
  let sim = 0;
  if (q.length >= 2 && r.length > q.length && r.startsWith(q)) sim = PREFIX_SIM;
  const maxD = allowedEdits(Math.min(q.length, r.length));
  if (maxD > 0 && Math.abs(q.length - r.length) <= maxD) {
    const d = boundedOSA(q, r, maxD);
    if (d <= maxD) sim = Math.max(sim, 1 - d / Math.max(q.length, r.length));
  }
  return sim;
}

export class SaccoSearch<T extends { sacco_company: string }> {
  private readonly rows: Row<T>[] = [];
  private readonly postings = new Map<string, number[]>();
  private readonly vocab: string[];
  private readonly fuzzy: FuzzyIndex<number>;
  private readonly maxPostings: number;
  private readonly maxTokenCandidates: number;

  constructor(items: readonly T[], options: SaccoSearchOptions = {}) {
    this.maxPostings = options.maxPostingsPerToken ?? 4000;
    this.maxTokenCandidates = options.maxTokenCandidates ?? 300;

    items.forEach((item, i) => {
      const norm = normalizeText(item.sacco_company);
      const tokens = norm ? norm.split(' ') : [];
      this.rows.push({ item, lower: item.sacco_company.toLowerCase(), norm, compact: norm.replace(/ /g, ''), starts: tokenStarts(tokens), tokens });
      for (const t of new Set(tokens)) {
        const list = this.postings.get(t);
        if (list) list.push(i);
        else this.postings.set(t, [i]);
      }
    });
    this.vocab = Array.from(this.postings.keys()).sort();
    this.fuzzy = new FuzzyIndex<number>(
      this.rows.map((r, i) => ({ id: String(i), text: r.item.sacco_company, data: i })),
      { threshold: options.fuzzyFloor ?? 0.5, maxResults: 25 },
    );
  }

  /** Vocabulary tokens the query token could mean, with postings small enough to walk. */
  private expand(t: string): string[] {
    const out = new Set<string>();
    if (this.postings.has(t)) out.add(t);

    if (t.length >= 2) {
      let lo = 0;
      let hi = this.vocab.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (this.vocab[mid] < t) lo = mid + 1;
        else hi = mid;
      }
      for (let i = lo; i < this.vocab.length && this.vocab[i].startsWith(t) && out.size < 300; i++) {
        out.add(this.vocab[i]);
      }
    }

    const maxD = allowedEdits(t.length);
    if (maxD > 0) {
      for (const v of this.vocab) {
        if (Math.abs(v.length - t.length) > maxD) continue;
        if (boundedOSA(t, v, maxD) <= maxD) out.add(v);
      }
    }
    return Array.from(out).filter((v) => (this.postings.get(v)?.length ?? 0) <= this.maxPostings);
  }

  /** One-to-one: each record token satisfies at most one query token. */
  private tokenScore(qTokens: string[], rTokens: string[]): number {
    if (rTokens.length === 0) return 0;
    let sum = 0;
    const used = new Set<number>();
    for (const q of qTokens) {
      let best = 0;
      let bestJ = -1;
      for (let j = 0; j < rTokens.length; j++) {
        if (used.has(j)) continue;
        const s = tokenSim(q, rTokens[j]);
        if (s > best) {
          best = s;
          bestJ = j;
        }
      }
      if (best >= MIN_TOKEN_SIM) {
        sum += best;
        used.add(bestJ);
      }
    }
    return (sum / qTokens.length) * (0.9 + 0.1 * (used.size / rTokens.length));
  }

  public search(query: string, threshold = 0.4, limit = 50): SaccoSearchHit<T>[] {
    const raw = query.toLowerCase().trim();
    const nq = normalizeText(query);
    if (!raw && !nq) return [];

    const best = new Map<number, number>();
    const startRank = new Map<number, number>();
    const put = (i: number, s: number): void => {
      if (s > (best.get(i) ?? 0)) best.set(i, s);
    };

    // Stage A: exact substring, on the raw lowercase name (page.ts) or the normalized name.
    for (let i = 0; i < this.rows.length; i++) {
      const r = this.rows[i];
      const pos = nq ? r.norm.indexOf(nq) : -1;
      if ((raw && r.lower.includes(raw)) || pos >= 0) {
        best.set(i, 1);
        startRank.set(i, pos === 0 || (pos > 0 && r.norm[pos - 1] === ' ') ? 0 : 1);
      }
    }

    if (nq) {
      // Stage A2: substring with spaces and punctuation ignored, starting at a word boundary.
      // Finds "2knn" for "2K-NN", "kiberametro" for "Kibera Metro", and words split by line wraps.
      const qc = nq.replace(/ /g, '');
      if (qc.length >= COMPACT_MIN_LENGTH) {
        for (let i = 0; i < this.rows.length; i++) {
          if (best.get(i) === 1) continue;
          const r = this.rows[i];
          for (let p = r.compact.indexOf(qc); p >= 0; p = r.compact.indexOf(qc, p + 1)) {
            if (r.starts.has(p)) {
              put(i, COMPACT_SUBSTRING_SCORE);
              break;
            }
          }
        }
      }

      // Stage B: token match.
      const qTokens = Array.from(new Set(nq.split(' ')));
      const cand = new Map<number, number>();
      for (const t of qTokens) {
        for (const v of this.expand(t)) {
          for (const id of this.postings.get(v)!) cand.set(id, (cand.get(id) ?? 0) + 1);
        }
      }
      let ids = Array.from(cand.entries());
      if (ids.length > this.maxTokenCandidates) {
        ids.sort((a, b) => b[1] - a[1]);
        ids = ids.slice(0, this.maxTokenCandidates);
      }
      for (const [id] of ids) put(id, this.tokenScore(qTokens, this.rows[id].tokens));

      // Stage C: whole-name fuzzy index.
      for (const hit of this.fuzzy.search(query)) put(hit.record.data, hit.score);
    }

    type Hit = { i: number; s: number };
    const cmp = (a: Hit, b: Hit): number =>
      b.s - a.s ||
      (startRank.get(a.i) ?? 2) - (startRank.get(b.i) ?? 2) ||
      this.rows[a.i].norm.length - this.rows[b.i].norm.length ||
      a.i - b.i;
    const hits: Hit[] = [];
    for (const [i, s] of best) if (s >= threshold) hits.push({ i, s });
    if (hits.length <= limit || limit > hits.length / 4) {
      hits.sort(cmp);
    } else {
      // Keep only the best `limit` hits. Most hits tie, so most are rejected by one comparison.
      const top: Hit[] = [];
      for (const h of hits) {
        if (top.length === limit && cmp(h, top[limit - 1]) >= 0) continue;
        let lo = 0;
        let hi = top.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (cmp(top[mid], h) <= 0) lo = mid + 1;
          else hi = mid;
        }
        top.splice(lo, 0, h);
        if (top.length > limit) top.pop();
      }
      hits.length = 0;
      hits.push(...top);
    }
    return hits.slice(0, limit).map((h) => ({ item: this.rows[h.i].item, score: h.s }));
  }
}
