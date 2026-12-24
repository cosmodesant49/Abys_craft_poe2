// Crafting model: item state, modifier pool, currency effects, exact outcome enumeration and Monte Carlo.
//
// Facts used (game data / item descriptions): which mods can roll on a base (spawn tags), mod levels,
// groups (one mod per group), prefix/suffix limits (magic 1+1, rare 3+3), minimum modifier level of
// Greater/Perfect orbs, bone restrictions, omen effects.
// NOT known publicly: real spawn weights. Weights come from `tierWeight` (an estimate the user controls).
import type { BaseRow, ModRow } from '../types';
import { modAllowedOn, familyKey } from '../tiers';

export type Rarity = 'normal' | 'magic' | 'rare';
export type Side = 'p' | 's';
export type Lord = 'Ulaman' | 'Amanamu' | 'Kurgal';

export interface CMod {
  /** undefined for an unrevealed (veiled) desecrated mod */
  mod?: ModRow;
  side: Side;
  vals?: number[];
  fractured?: boolean;
  desecrated?: boolean;
  /** unrevealed desecrated mod: minimum level of the reveal options and optional lord guarantee */
  veiled?: { minLvl: number; lord?: Lord };
  /** user: losing this mod makes the craft a failure */
  keep?: boolean;
}

export interface CItem {
  base: BaseRow;
  ilvl: number;
  rarity: Rarity;
  mods: CMod[];
}

export const SIDE_LIMIT: Record<Rarity, number> = { normal: 0, magic: 1, rare: 3 };
export const sideCount = (it: CItem, s: Side) => it.mods.filter((m) => m.side === s).length;
export const sideOpen = (it: CItem, s: Side) => sideCount(it, s) < SIDE_LIMIT[it.rarity];
export const cloneItem = (it: CItem): CItem => ({ ...it, mods: it.mods.slice() });
export const modLevel = (m: CMod) => m.mod?.lvl ?? m.veiled?.minLvl ?? 0;

export type Rng = () => number;
/** small deterministic PRNG for reproducible Monte Carlo */
export function rng(seed = 12345): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- pool & weights

export interface PoolOpts {
  sides?: Side[];
  minLvl?: number;
  /** only mods sharing an implicit tag with an existing mod (Homogenising omens) */
  homog?: boolean;
  /** 0 = regular affixes, 'reveal' = regular + desecrated (Well of Souls) */
  domain?: 0 | 'reveal';
  lord?: Lord;
  /** extra groups to treat as taken */
  takenGroups?: Set<string>;
}

export class Pool {
  /** family key -> mods sorted by level ascending */
  readonly families = new Map<string, ModRow[]>();
  readonly weights = new Map<string, number>();
  readonly tier = new Map<string, { tier: number; total: number }>();
  readonly mods: ModRow[] = [];

  /** decay 0..0.6: each higher tier is (1-decay) times as likely as the one below. 0 = all tiers equal. */
  constructor(allMods: ModRow[], readonly base: BaseRow, readonly decay: number) {
    for (const m of allMods) {
      if (!modAllowedOn(m, base.tags)) continue;
      this.mods.push(m);
      const k = familyKey(m);
      let f = this.families.get(k);
      if (!f) this.families.set(k, (f = []));
      f.push(m);
    }
    for (const f of this.families.values()) {
      f.sort((a, b) => a.lvl - b.lvl || a.st[0][2] - b.st[0][2]);
      f.forEach((m, i) => {
        this.weights.set(m.id, tierWeight(i, decay));
        this.tier.set(m.id, { tier: f.length - i, total: f.length });
      });
    }
  }

  weight(m: ModRow): number {
    return this.weights.get(m.id) ?? 0;
  }

  family(m: ModRow): ModRow[] {
    return this.families.get(familyKey(m)) ?? [m];
  }

  /** Mods that can be added to the item right now, with weights. */
  candidates(it: CItem, o: PoolOpts = {}): [ModRow, number][] {
    const groups = new Set<string>(o.takenGroups ?? []);
    const tags = new Set<string>();
    for (const c of it.mods) {
      if (!c.mod) continue;
      for (const g of c.mod.g) groups.add(g);
      for (const t of c.mod.tg ?? []) tags.add(t);
    }
    const sides = (o.sides ?? ['p', 's']).filter((s) => sideOpen(it, s));
    const out: [ModRow, number][] = [];
    for (const m of this.mods) {
      if (o.domain === 'reveal' ? false : m.d !== 0) continue;
      if (!sides.includes(m.t)) continue;
      if (m.lvl > it.ilvl || m.lvl < (o.minLvl ?? 0)) continue;
      if (m.g.some((g) => groups.has(g))) continue;
      if (o.homog && !(m.tg ?? []).some((t) => tags.has(t))) continue;
      if (o.lord && !m.id.includes(o.lord)) continue;
      const w = this.weight(m);
      if (w > 0) out.push([m, w]);
    }
    return out;
  }
}

/** Estimated weight of the i-th lowest tier. Not game data: see the note on the page. */
export function tierWeight(i: number, decay: number): number {
  return 1000 * Math.pow(1 - decay, i);
}

// ---------------------------------------------------------------- currencies

export type Op =
  | { op: 'rarity'; to: Rarity }
  | { op: 'clear' }
  | { op: 'remove'; n: number; sides?: Side[]; only?: 'desecrated' | 'lowest' }
  | { op: 'add'; sides?: Side[]; minLvl?: number; homog?: boolean }
  | { op: 'fixed'; mod: ModRow }
  | { op: 'fracture' }
  | { op: 'veil'; minLvl: number; sides?: Side[]; lord?: Lord };

export interface Outcome {
  p: number;
  item: CItem;
  removed: CMod[];
  added: ModRow[];
  fractured?: CMod;
  veiled?: CMod;
}

const removable = (it: CItem, sides?: Side[], only?: 'desecrated' | 'lowest'): CMod[] => {
  let l = it.mods.filter((m) => !m.fractured && (!sides || sides.includes(m.side)));
  if (only === 'desecrated') l = l.filter((m) => m.desecrated || m.veiled);
  if (only === 'lowest' && l.length) {
    const lo = Math.min(...l.map(modLevel));
    l = l.filter((m) => modLevel(m) === lo);
  }
  return l;
};

type Branch = { p: number; item: CItem; removed: CMod[]; added: ModRow[]; fractured?: CMod; veiled?: CMod };

function stepExact(pool: Pool, b: Branch, op: Op): Branch[] {
  const it = b.item;
  switch (op.op) {
    case 'rarity':
      return [{ ...b, item: { ...it, rarity: op.to } }];
    case 'clear':
      return [{ ...b, item: { ...it, mods: it.mods.filter((m) => m.fractured) }, removed: [...b.removed, ...it.mods.filter((m) => !m.fractured)] }];
    case 'remove': {
      let out: Branch[] = [b];
      for (let k = 0; k < op.n; k++) {
        const next: Branch[] = [];
        for (const x of out) {
          const l = removable(x.item, op.sides, op.only);
          if (!l.length) {
            next.push(x);
            continue;
          }
          for (const m of l)
            next.push({ ...x, p: x.p / l.length, item: { ...x.item, mods: x.item.mods.filter((y) => y !== m) }, removed: [...x.removed, m] });
        }
        out = next;
      }
      return out;
    }
    case 'add': {
      const c = pool.candidates(it, op);
      if (!c.length) return [b];
      const tot = c.reduce((s, [, w]) => s + w, 0);
      return c.map(([m, w]) => ({ ...b, p: (b.p * w) / tot, item: { ...it, mods: [...it.mods, { mod: m, side: m.t }] }, added: [...b.added, m] }));
    }
    case 'fixed':
      return [{ ...b, item: { ...it, mods: [...it.mods, { mod: op.mod, side: op.mod.t }] }, added: [...b.added, op.mod] }];
    case 'fracture': {
      const l = it.mods.filter((m) => !m.fractured);
      return l.map((m) => {
        const f = { ...m, fractured: true };
        return { ...b, p: b.p / l.length, item: { ...it, mods: it.mods.map((y) => (y === m ? f : y)) }, fractured: m };
      });
    }
    case 'veil': {
      // full item: a random modifier is removed first (poe2db: "If modifiers are full then a random modifier is also removed")
      let pre: Branch[] = [b];
      const full = (x: CItem) => (op.sides ?? ['p', 's']).every((s) => !sideOpen(x, s as Side));
      if (full(it)) pre = stepExact(pool, b, { op: 'remove', n: 1, sides: op.sides });
      const out: Branch[] = [];
      for (const x of pre) {
        const sides = (op.sides ?? (['p', 's'] as Side[])).filter((s) => sideOpen(x.item, s));
        for (const s of sides) {
          const v: CMod = { side: s, desecrated: true, veiled: { minLvl: op.minLvl, lord: op.lord } };
          out.push({ ...x, p: x.p / sides.length, item: { ...x.item, mods: [...x.item.mods, v] }, veiled: v });
        }
      }
      return out;
    }
  }
}

function pick<T>(l: [T, number][], r: Rng): T {
  const tot = l.reduce((s, [, w]) => s + w, 0);
  let x = r() * tot;
  for (const [v, w] of l) if ((x -= w) < 0) return v;
  return l[l.length - 1][0];
}

/** One random application (used by "Применить" and by Monte Carlo). */
export function sample(pool: Pool, item: CItem, ops: Op[], r: Rng): Outcome {
  let b: Branch = { p: 1, item, removed: [], added: [] };
  for (const op of ops) {
    const br = stepExact(pool, b, op);
    // weighted choice among exact branches of this single step (cheap: one step at a time)
    b = pick(br.map((x) => [x, x.p] as [Branch, number]), r);
    b = { ...b, p: 1 };
  }
  return b;
}

export interface Distribution {
  outcomes: Outcome[];
  exact: boolean;
  /** P(mod id is among added mods) */
  addP: Map<string, number>;
  /** P(this existing mod is removed) */
  removeP: Map<CMod, number>;
  fractureP: Map<CMod, number>;
  /** P(unrevealed mod lands on side) */
  veilSide: { p: number; s: number };
  /** nothing can change (currency cannot do anything) */
  empty: boolean;
}

const MAX_BRANCHES = 60000;

export function distribution(pool: Pool, item: CItem, ops: Op[], samples = 10000): Distribution {
  let branches: Branch[] = [{ p: 1, item, removed: [], added: [] }];
  let exact = true;
  outer: for (const op of ops) {
    const next: Branch[] = [];
    for (const b of branches) {
      next.push(...stepExact(pool, b, op));
      if (next.length > MAX_BRANCHES) {
        exact = false;
        break outer;
      }
    }
    branches = next;
  }
  if (!exact) {
    const r = rng(7);
    branches = [];
    for (let i = 0; i < samples; i++) branches.push({ ...sample(pool, item, ops, r), p: 1 / samples });
  }
  const addP = new Map<string, number>();
  const removeP = new Map<CMod, number>();
  const fractureP = new Map<CMod, number>();
  const veilSide = { p: 0, s: 0 };
  for (const b of branches) {
    for (const m of new Set(b.added.map((x) => x.id))) addP.set(m, (addP.get(m) ?? 0) + b.p);
    for (const m of b.removed) removeP.set(m, (removeP.get(m) ?? 0) + b.p);
    if (b.fractured) fractureP.set(b.fractured, (fractureP.get(b.fractured) ?? 0) + b.p);
    if (b.veiled) veilSide[b.veiled.side] += b.p;
  }
  const empty = branches.every((b) => !b.added.length && !b.removed.length && !b.fractured && !b.veiled);
  return { outcomes: branches, exact, addP, removeP, fractureP, veilSide, empty };
}

// ---------------------------------------------------------------- success

export interface Goal {
  /** accepted mod ids */
  want: Set<string>;
  /** 'any' = at least one added mod is wanted; 'all' = every added mod is wanted */
  mode: 'any' | 'all';
}

export function isSuccess(o: Outcome, g: Goal): boolean {
  if (o.removed.some((m) => m.keep)) return false;
  if (o.fractured) return !!o.fractured.keep;
  if (!o.added.length) return true;
  return g.mode === 'all' ? o.added.every((m) => g.want.has(m.id)) : o.added.some((m) => g.want.has(m.id));
}

export function successP(d: Distribution, g: Goal): number {
  return d.outcomes.reduce((s, o) => s + (isSuccess(o, g) ? o.p : 0), 0);
}

// ---------------------------------------------------------------- Well of Souls (reveal)

export const REVEAL_OPTIONS = 3;

/** Draw the reveal options: distinct groups, weighted, from regular + desecrated mods of that side. */
export function revealOptions(pool: Pool, item: CItem, veiled: CMod, r: Rng): ModRow[] {
  const rest: CItem = { ...item, mods: item.mods.filter((m) => m !== veiled) };
  const v = veiled.veiled!;
  const taken = new Set<string>();
  const out: ModRow[] = [];
  for (let k = 0; k < REVEAL_OPTIONS; k++) {
    const lord = k === 0 ? v.lord : undefined;
    const c = pool.candidates(rest, { sides: [veiled.side], minLvl: v.minLvl, domain: 'reveal', lord, takenGroups: taken });
    if (!c.length) break;
    const m = pick(c, r);
    out.push(m);
    for (const g of m.g) taken.add(g);
  }
  return out;
}

export interface RevealStats {
  /** P(at least one wanted option), without and with one reroll (Omen of Abyssal Echoes) */
  pAny: number;
  pAnyEcho: number;
  /** P(mod appears among the options) */
  appear: Map<string, number>;
  pool: [ModRow, number][];
}

export function revealStats(pool: Pool, item: CItem, veiled: CMod, want: Set<string>, samples = 20000): RevealStats {
  const r = rng(11);
  const appear = new Map<string, number>();
  let hit = 0;
  for (let i = 0; i < samples; i++) {
    const o = revealOptions(pool, item, veiled, r);
    for (const m of o) appear.set(m.id, (appear.get(m.id) ?? 0) + 1 / samples);
    if (o.some((m) => want.has(m.id))) hit++;
  }
  const pAny = hit / samples;
  const rest: CItem = { ...item, mods: item.mods.filter((m) => m !== veiled) };
  return {
    pAny,
    pAnyEcho: 1 - (1 - pAny) * (1 - pAny),
    appear,
    pool: pool.candidates(rest, { sides: [veiled.side], minLvl: veiled.veiled!.minLvl, domain: 'reveal' }),
  };
}

// ---------------------------------------------------------------- Divine Orb

/** Probability that every stat of the given mods rolls into the top part of its range (q = 0.5: upper half). */
export function divineP(mods: CMod[], q: number): number {
  let p = 1;
  for (const c of mods) {
    if (!c.mod) continue;
    for (const [, lo, hi] of c.mod.st) {
      const a = Math.min(lo, hi), z = Math.max(lo, hi);
      const n = z - a + 1;
      const t = a + Math.ceil(q * (z - a));
      p *= (z - t + 1) / n;
    }
  }
  return p;
}

export function divineRoll(c: CMod, r: Rng): number[] | undefined {
  return c.mod?.st.map(([, lo, hi]) => Math.min(lo, hi) + Math.floor(r() * (Math.abs(hi - lo) + 1)));
}
