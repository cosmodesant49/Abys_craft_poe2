// Modifier eligibility, tier families and tier lookup.
import type { BaseRow, DataFile, ModRow, StatEntry } from './types';

/** First spawn-weight tag that the base has decides; order matters. */
export function modAllowedOn(mod: ModRow, baseTags: readonly string[]): boolean {
  for (const [tag, w] of mod.sw) if (baseTags.includes(tag)) return w > 0;
  return false;
}

export function familyKey(m: ModRow): string {
  return `${m.d}|${m.t}|${[...m.g].sort().join(',')}|${m.st.map((s) => s[0]).sort().join(',')}`;
}

export interface TierInfo {
  mod: ModRow;
  /** 1 = best (highest required level) */
  tier: number;
  total: number;
  family: ModRow[];
}

export class TierIndex {
  readonly families = new Map<string, ModRow[]>();
  readonly byStat = new Map<string, ModRow[]>();

  constructor(readonly mods: ModRow[], readonly base: BaseRow) {
    for (const m of mods) {
      if (!modAllowedOn(m, base.tags)) continue;
      const k = familyKey(m);
      let f = this.families.get(k);
      if (!f) this.families.set(k, (f = []));
      f.push(m);
      for (const [s] of m.st) {
        let l = this.byStat.get(s);
        if (!l) this.byStat.set(s, (l = []));
        l.push(m);
      }
    }
    for (const f of this.families.values()) f.sort((a, b) => b.lvl - a.lvl || b.st[0][2] - a.st[0][2]);
  }

  tierOf(mod: ModRow): TierInfo {
    const family = this.families.get(familyKey(mod))!;
    return { mod, tier: family.indexOf(mod) + 1, total: family.length, family };
  }

  modsWithStat(stat: string): ModRow[] {
    return this.byStat.get(stat) ?? [];
  }
}

/** A recognised line: candidates for its stat and parsed numbers. */
export interface StatLine {
  text: string;
  template: string;
  values: number[];
  entries: StatEntry[];
}

/** Value assigned to a stat of a mod (negated templates flip the sign). */
function lineValue(line: StatLine, entry: StatEntry, k = 0): number {
  const v = line.values[k] ?? NaN;
  return entry.neg ? -v : v;
}

export interface ModMatch {
  mod: ModRow;
  info: TierInfo;
  /** per mod stat: the value read from the screenshot */
  values: number[];
  /** trade ids for each mod stat (explicit / desecrated) */
  trade: { ex?: string; de?: string; stat: string }[];
  /** 0..1 position of the roll inside each stat range (average) */
  roll: number;
  /** the value lies inside the tier ranges */
  inRange: boolean;
}

/**
 * Find mods that produce exactly these lines (one line = one stat; hybrid = several lines).
 * Returns matches inside range first; if none, closest families with inRange=false.
 */
export function matchMod(idx: TierIndex, lines: StatLine[]): ModMatch[] {
  if (!lines.length || lines.some((l) => !l.entries.length)) return [];
  // candidate mods: contain a stat of the first line and have as many stats as lines
  const first = lines[0];
  const cand = new Set<ModRow>();
  for (const e of first.entries) for (const m of idx.modsWithStat(e.s)) cand.add(m);
  const out: ModMatch[] = [];
  for (const mod of cand) {
    const assigned = assign(mod, lines);
    if (!assigned) continue;
    const info = idx.tierOf(mod);
    let inRange = true;
    let roll = 0;
    mod.st.forEach(([, lo, hi], i) => {
      const v = assigned.values[i];
      if (!(v >= lo && v <= hi)) inRange = false;
      roll += hi > lo ? Math.min(1, Math.max(0, (v - lo) / (hi - lo))) : 1;
    });
    out.push({ mod, info, values: assigned.values, trade: assigned.trade, roll: roll / mod.st.length, inRange });
  }
  out.sort((a, b) => Number(b.inRange) - Number(a.inRange) || a.info.tier - b.info.tier);
  const ok = out.filter((m) => m.inRange);
  if (ok.length) return ok;
  return out;
}

/** Map lines onto the stats of a mod. Every line must be used; every mod stat must get a value. */
function assign(mod: ModRow, lines: StatLine[]): { values: number[]; trade: ModMatch['trade'] } | null {
  const values: number[] = new Array(mod.st.length).fill(NaN);
  const trade: ModMatch['trade'] = mod.st.map(([s]) => ({ stat: s }));
  for (const line of lines) {
    let used = false;
    for (const e of line.entries) {
      const i = mod.st.findIndex(([s], j) => s === e.s && Number.isNaN(values[j]));
      if (i < 0) continue;
      values[i] = lineValue(line, e, 0);
      trade[i] = { stat: e.s, ex: e.ex, de: e.de };
      // "Adds # to # damage": a second number fills the next stat of the mod
      if (line.values.length === 2 && i + 1 < mod.st.length && Number.isNaN(values[i + 1])) {
        values[i + 1] = lineValue(line, e, 1);
        trade[i + 1] = { stat: mod.st[i + 1][0], ex: e.ex, de: e.de };
      }
      used = true;
      break;
    }
    if (!used) return null;
  }
  if (values.some((v) => Number.isNaN(v))) return null;
  return { values, trade };
}

/** Tier score for "higher tier" ranking: (total - tier + roll) / total. */
export function tierScore(m: ModMatch): number {
  return (m.info.total - m.info.tier + m.roll) / m.info.total;
}

export function findBaseByName(data: DataFile, name: string): BaseRow[] {
  const n = name.toLowerCase().replace(/ё/g, 'е').trim();
  return data.bases.filter((b) => b.ru.toLowerCase().replace(/ё/g, 'е') === n);
}
