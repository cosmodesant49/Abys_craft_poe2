// OCR line -> dictionary template (exact first, then Levenshtein).
import { similarity, templatize } from './text';
import type { DataFile } from './types';
import type { StatLine } from './tiers';

export interface MatchResult extends StatLine {
  score: number;
  exact: boolean;
}

export class StatMatcher {
  private keys: string[];
  private byLen = new Map<number, string[]>();

  constructor(private data: DataFile) {
    this.keys = Object.keys(data.stats);
    for (const k of this.keys) {
      const l = k.length;
      let a = this.byLen.get(l);
      if (!a) this.byLen.set(l, (a = []));
      a.push(k);
    }
  }

  match(line: string, threshold = 0.85): MatchResult | null {
    const { template, values } = templatize(line);
    if (!template || template.length < 4) return null;
    const holes = (template.match(/#/g) ?? []).length;
    if (holes !== values.length) return null;
    const exact = this.data.stats[template];
    if (exact) return { text: line, template, values, entries: exact, score: 1, exact: true };
    let best: string | null = null;
    let bestScore = 0;
    const L = template.length;
    const maxD = Math.ceil(L * (1 - threshold)) + 1;
    for (let l = L - maxD; l <= L + maxD; l++) {
      for (const k of this.byLen.get(l) ?? []) {
        if ((k.match(/#/g) ?? []).length !== holes) continue;
        const s = similarity(template, k);
        if (s > bestScore) {
          bestScore = s;
          best = k;
        }
      }
    }
    if (!best || bestScore < threshold) return null;
    return { text: line, template: best, values, entries: this.data.stats[best], score: bestScore, exact: false };
  }

  /** Suggestions for manual entry. */
  suggest(query: string, limit = 12): string[] {
    const q = query.toLowerCase().replace(/ё/g, 'е').replace(/\d+/g, '#').trim();
    if (q.length < 2) return [];
    const words = q.split(/\s+/).filter((w) => w !== '#' && w !== '+#');
    return this.keys
      .filter((k) => words.every((w) => k.includes(w.replace(/^\+/, ''))))
      .sort((a, b) => a.length - b.length)
      .slice(0, limit);
  }
}
