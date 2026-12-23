// Item model -> full analysis (bases, tiers, defences with quality & rune, trade links, verdicts).
import type { BaseRow, DataFile } from './types';
import { StatMatcher, type MatchResult } from './matcher';
import { TierIndex, matchMod, tierScore, type ModMatch } from './tiers';
import { defences, sumLocal, defenceValue, type Defences, type StatValue, zero, DEFS } from './armour';
import { tradeUrl, type TradeHost, type TradeStat } from './trade';
import { weightOf, type Goal, GOALS } from './weights';
import { normalizeText } from './text';

export interface ItemInput {
  baseName?: string;
  classRu?: string;
  shown: Partial<Defences>;
  quality: number;
  req: { lvl?: number; str?: number; dex?: number; int?: number };
  props: string[];
  variants: string[][];
  /** the item already has a rune in its socket */
  hasRune?: boolean;
}

export interface Settings {
  runePct: number;
  quality: number;
  goal: Goal;
  league: string;
  host: TradeHost;
  minFactor: number;
  baseId?: string;
}

export interface LineResult {
  text: string;
  match: MatchResult | null;
  options: ModMatch[];
  /** possible hybrids this line can be part of (stacked lines) */
  hybrids: { match: ModMatch; partner: number }[];
  /** recognised but the number fits no tier */
  suspicious: boolean;
}

export interface VariantResult {
  lines: LineResult[];
  options: ModMatch[];
  best?: ModMatch;
  defences: Defences;
  tierScore: number;
  useScore: number;
  trade?: string;
  tradeWide?: string;
  recognised: boolean;
}

export interface Analysis {
  base?: BaseRow;
  baseCandidates: BaseRow[];
  classKey?: string;
  props: LineResult[];
  current: Defences;
  variants: VariantResult[];
  bestTier?: number;
  bestUse?: number;
  explainTier?: string;
  explainUse?: string;
}

export class Analyzer {
  readonly matcher: StatMatcher;
  private idxCache = new Map<string, TierIndex>();
  constructor(readonly data: DataFile) {
    this.matcher = new StatMatcher(data);
  }

  index(base: BaseRow): TierIndex {
    let i = this.idxCache.get(base.id);
    if (!i) this.idxCache.set(base.id, (i = new TierIndex(this.data.mods, base)));
    return i;
  }

  classKeyByRu(ru?: string): string | undefined {
    if (!ru) return undefined;
    const n = normalizeText(ru);
    return Object.entries(this.data.classes).find(([, c]) => normalizeText(c.ru) === n)?.[0];
  }

  /** Bases by exact or near name; otherwise by class + defences + requirements. */
  findBases(item: ItemInput, localStats: StatValue[]): BaseRow[] {
    const bases = this.data.bases;
    if (item.baseName) {
      const n = normalizeText(item.baseName);
      const exact = bases.filter((b) => normalizeText(b.ru) === n);
      if (exact.length) return dedupe(exact);
      const inside = bases.filter((b) => n.includes(normalizeText(b.ru)) && b.ru.length >= 5);
      if (inside.length) return dedupe(inside.sort((a, b) => b.ru.length - a.ru.length).slice(0, 1));
    }
    const cls = this.classKeyByRu(item.classRu);
    const { flat, inc } = sumLocal(localStats);
    const q = item.quality;
    const byDef = bases.filter((b) => {
      if (cls && b.cls !== cls) return false;
      for (const d of DEFS) {
        const shown = item.shown[d];
        const has = b[d] > 0;
        if (shown === undefined) {
          if (has && Object.keys(item.shown).length) return false;
          continue;
        }
        if (!has) return false;
        if (Math.abs(defenceValue(b[d], flat[d], inc[d], q) - shown) > 2) return false;
      }
      return true;
    });
    // requirements only narrow the choice: red numbers are the hardest for OCR
    const byReq = byDef.filter((b) => {
      if (item.req.str !== undefined && b.req[1] && b.req[1] !== item.req.str) return false;
      if (item.req.dex !== undefined && b.req[2] && b.req[2] !== item.req.dex) return false;
      if (item.req.int !== undefined && b.req[3] && b.req[3] !== item.req.int) return false;
      if (item.req.lvl !== undefined && b.req[0] > item.req.lvl) return false;
      return true;
    });
    const res = byReq.length ? byReq : byDef;
    return dedupe(res);
  }

  analyze(item: ItemInput, s: Settings): Analysis {
    const propMatches = item.props.map((t) => this.matcher.match(t));
    // local stats for base detection: try every candidate stat id, sumLocal ignores non-local ids
    const localFor = (pick: (m: MatchResult) => string | undefined): StatValue[] =>
      propMatches.flatMap((m) => {
        if (!m) return [];
        const st = pick(m);
        return st ? [{ stat: st, value: m.values[0] }] : [];
      });
    const localGuess = localFor((m) => m.entries.find((e) => /^local_/.test(e.s))?.s ?? m.entries[0].s);
    let candidates = this.findBases(item, localGuess);
    const base = (s.baseId && this.data.bases.find((b) => b.id === s.baseId)) || (candidates.length === 1 ? candidates[0] : candidates[0]);
    const res: Analysis = { base, baseCandidates: candidates, props: [], current: zero(), variants: [] };
    if (!base) {
      res.props = propMatches.map((m, i) => ({ text: item.props[i], match: m, options: [], hybrids: [], suspicious: false }));
      return res;
    }
    res.classKey = base.cls;
    const idx = this.index(base);

    // ---- item properties
    res.props = propMatches.map((m, i) => {
      const options = m ? matchMod(idx, [m]) : [];
      return { text: item.props[i], match: m, options, hybrids: [], suspicious: !!m && (!options.length || !options[0].inRange) };
    });
    // stacked lines: a 2-stat hybrid may hide inside two property lines
    for (let i = 0; i < res.props.length; i++) {
      for (let j = i + 1; j < res.props.length; j++) {
        const a = res.props[i].match, b = res.props[j].match;
        if (!a || !b) continue;
        for (const h of matchMod(idx, [a, b])) {
          if (h.mod.st.length !== 2) continue;
          if (!fitsHybrid(idx, h, [a, b])) continue;
          res.props[i].hybrids.push({ match: h, partner: j });
          res.props[j].hybrids.push({ match: h, partner: i });
        }
        // matchMod only returns in-range; also try partial hybrids where the hybrid is smaller than the lines
        for (const h of partialHybrids(idx, a, b)) {
          if (res.props[i].hybrids.some((x) => x.match.mod === h.mod)) continue;
          res.props[i].hybrids.push({ match: h, partner: j });
          res.props[j].hybrids.push({ match: h, partner: i });
        }
      }
    }
    for (const p of res.props) if (p.suspicious && p.hybrids.length) p.suspicious = false;

    // ---- defences
    const propStats: StatValue[] = res.props.flatMap((p) => {
      const o = p.options[0];
      if (o) return o.mod.st.map(([st], k) => ({ stat: st, value: o.values[k] }));
      if (p.match) return [{ stat: p.match.entries[0].s, value: p.match.values[0] }];
      return [];
    });
    const { flat, inc } = sumLocal(propStats);
    const baseDef: Defences = { ar: base.ar, ev: base.ev, es: base.es };
    res.current = defences({ base: baseDef, flat, inc, runePct: 0, quality: item.quality });
    const quality = Math.max(item.quality, s.quality);
    const runePct = item.hasRune ? 0 : s.runePct;
    const propTrade: TradeStat[] = res.props.flatMap((p) => {
      const o = p.options[0];
      if (o) return o.mod.st.map(([st], k) => ({ stat: st, value: o.values[k], ex: o.trade[k].ex, de: o.trade[k].de }));
      if (p.match) {
        const e = p.match.entries[0];
        return [{ stat: e.s, value: p.match.values[0], ex: e.ex, de: e.de }];
      }
      return [];
    });
    const category = this.data.classes[base.cls]?.trade;

    // ---- variants
    for (const v of item.variants) {
      const lines = v.map((t) => this.matcher.match(t));
      const lr: LineResult[] = lines.map((m, i) => ({ text: v[i], match: m, options: [], hybrids: [], suspicious: false }));
      const ok = lines.every(Boolean);
      const options = ok ? matchMod(idx, lines as MatchResult[]) : [];
      const best = options[0];
      for (const l of lr) l.suspicious = !!l.match && (!best || !best.inRange);
      const vStats: StatValue[] = best ? best.mod.st.map(([st], k) => ({ stat: st, value: best.values[k] })) : [];
      const vl = sumLocal(vStats);
      const def = defences({ base: baseDef, flat, inc, variantFlat: vl.flat, variantInc: vl.inc, runePct, quality });
      const vTrade: TradeStat[] = best
        ? best.mod.st.map(([st], k) => ({ stat: st, value: best.values[k], ex: best.trade[k].ex, de: best.trade[k].de }))
        : [];
      const tradeBase = { host: s.host, league: s.league, category, stats: [...propTrade, ...vTrade], defences: def };
      res.variants.push({
        lines: lr,
        options,
        best,
        defences: def,
        tierScore: best && best.inRange ? tierScore(best) : -1,
        useScore: best && best.inRange ? useScore(idx, best, s.goal) : -1,
        recognised: !!best,
        trade: best ? tradeUrl({ ...tradeBase, minFactor: s.minFactor, quality: 20, runeSocket: true }) : undefined,
        tradeWide: best ? tradeUrl({ ...tradeBase, minFactor: Math.min(0.8, s.minFactor), runeSocket: true }) : undefined,
      });
    }

    const valid = res.variants.map((v, i) => [v, i] as const).filter(([v]) => v.tierScore >= 0);
    if (valid.length) {
      const bt = valid.reduce((a, b) => (b[0].tierScore > a[0].tierScore ? b : a));
      const bu = valid.reduce((a, b) => (b[0].useScore > a[0].useScore ? b : a));
      res.bestTier = bt[1];
      res.bestUse = bu[1];
      res.explainTier = explainTier(bt[0]);
      res.explainUse = explainUse(bu[0], bt[0], s.goal);
    }
    return res;
  }
}

function dedupe(b: BaseRow[]): BaseRow[] {
  const seen = new Set<string>();
  return b.filter((x) => {
    const k = `${x.ru}|${x.ar}|${x.ev}|${x.es}|${x.req.join(',')}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function fitsHybrid(_idx: TierIndex, h: ModMatch, _lines: MatchResult[]): boolean {
  return h.inRange;
}

/** Hybrid smaller than both lines: the rest of each line must fit a single-stat tier (or be zero). */
function partialHybrids(idx: TierIndex, a: MatchResult, b: MatchResult): ModMatch[] {
  const out: ModMatch[] = [];
  const singles = (stat: string) => idx.modsWithStat(stat).filter((m) => m.st.length === 1);
  const canRest = (stat: string, lo: number, hi: number) =>
    lo <= 0 || singles(stat).some((m) => m.st[0][1] <= hi && m.st[0][2] >= lo);
  for (const ea of a.entries) {
    for (const eb of b.entries) {
      for (const mod of idx.modsWithStat(ea.s)) {
        if (mod.st.length !== 2) continue;
        const ia = mod.st.findIndex((x) => x[0] === ea.s);
        const ib = mod.st.findIndex((x) => x[0] === eb.s);
        if (ia < 0 || ib < 0 || ia === ib) continue;
        const va = a.values[0], vb = b.values[0];
        const [, la, ha] = mod.st[ia];
        const [, lb, hb] = mod.st[ib];
        if (va < la || vb < lb) continue;
        if (!canRest(ea.s, va - ha, va - la) || !canRest(eb.s, vb - hb, vb - lb)) continue;
        const info = idx.tierOf(mod);
        const values = mod.st.map((_, k) => (k === ia ? Math.min(va, ha) : Math.min(vb, hb)));
        out.push({
          mod,
          info,
          values,
          trade: mod.st.map(([st], k) => (k === ia ? { stat: st, ex: ea.ex, de: ea.de } : { stat: st, ex: eb.ex, de: eb.de })),
          roll: 0.5,
          inRange: false,
        });
      }
    }
  }
  return out;
}

/** Usefulness: Σ weight(stat) × (value / best value of that stat on this base) / stats. */
function useScore(idx: TierIndex, m: ModMatch, goal: Goal): number {
  let s = 0;
  m.mod.st.forEach(([st], k) => {
    const top = Math.max(...idx.modsWithStat(st).map((x) => x.st.find((y) => y[0] === st)![2]));
    s += weightOf(goal, st) * Math.min(1, m.values[k] / (top || 1));
  });
  return s;
}

export function modLabel(m: ModMatch, lines: LineResult[]): string {
  return lines.map((l) => l.text.trim()).join(' и ') || m.mod.id;
}

function explainTier(v: VariantResult): string {
  const b = v.best!;
  const total = b.info.total;
  return `«${modLabel(b, v.lines)}»: T${b.info.tier} из ${total}, ближе всех к верхнему тиру своего свойства.`;
}

function explainUse(u: VariantResult, t: VariantResult, goal: Goal): string {
  const name = `«${modLabel(u.best!, u.lines)}»`;
  if (u === t) return `${name}: и выше тиром, и полезнее для цели «${GOALS[goal]}».`;
  return `${name} полезнее для цели «${GOALS[goal]}», хотя тир у «${modLabel(t.best!, t.lines)}» выше: важнее, что даёт свойство, а не его место в списке.`;
}

export { GOALS };
