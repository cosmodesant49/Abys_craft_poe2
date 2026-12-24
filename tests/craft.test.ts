import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import type { DataFile, ModRow } from '../src/types';
import { Pool, distribution, successP, sample, rng, revealOptions, revealStats, divineP, tierWeight, type CItem, type CMod } from '../src/craft/engine';
import { CURRENCIES } from '../src/craft/currency';
import { modText } from '../src/craft/text';

const data: DataFile = JSON.parse(fs.readFileSync('public/data/poe2-ru.json', 'utf8'));
const helm = data.bases.find((b) => b.ru === 'Большой шлем стража')!;
const ring = data.bases.find((b) => b.cls === 'Ring')!;
const pool = new Pool(data.mods, helm, 0.25);
const cur = (id: string) => CURRENCIES.find((c) => c.id === id)!;
const sum = (m: Map<unknown, number>) => [...m.values()].reduce((a, b) => a + b, 0);
const regular = (t: 'p' | 's') => pool.mods.filter((m) => m.d === 0 && m.t === t && m.lvl <= 82);
const byGroup = (t: 'p' | 's') => {
  const seen = new Set<string>();
  return regular(t).filter((m) => (seen.has(m.g[0]) ? false : (seen.add(m.g[0]), true)));
};
const mk = (mods: ModRow[], rarity: CItem['rarity'] = 'rare', ilvl = 82): CItem => ({ base: helm, ilvl, rarity, mods: mods.map((m) => ({ mod: m, side: m.t })) });

describe('craft engine', () => {
  it('weights: decay 0 means equal tiers, otherwise higher tiers are rarer', () => {
    expect(tierWeight(5, 0)).toBe(tierWeight(0, 0));
    expect(tierWeight(3, 0.25)).toBeLessThan(tierWeight(0, 0.25));
  });

  it('transmutation: one mod, probabilities sum to 1, respects item level', () => {
    const it = mk([], 'normal', 30);
    const d = distribution(pool, it, cur('CurrencyUpgradeToMagic').ops(it, new Set()));
    expect(d.exact).toBe(true);
    expect(sum(d.addP)).toBeCloseTo(1, 6);
    for (const id of d.addP.keys()) expect(pool.mods.find((m) => m.id === id)!.lvl).toBeLessThanOrEqual(30);
    expect(d.outcomes.every((o) => o.item.rarity === 'magic' && o.item.mods.length === 1)).toBe(true);
  });

  it('perfect transmutation: only modifiers of level 70+', () => {
    const it = mk([], 'normal');
    const d = distribution(pool, it, cur('CurrencyUpgradeToMagic3').ops(it, new Set()));
    expect(d.addP.size).toBeGreaterThan(0);
    for (const id of d.addP.keys()) expect(pool.mods.find((m) => m.id === id)!.lvl).toBeGreaterThanOrEqual(70);
  });

  it('exalted + sinistral omen adds only prefixes; full prefixes -> not usable', () => {
    const it = mk([byGroup('s')[0]]);
    const o = new Set(['OmenOnExaltAddPrefixes']);
    const d = distribution(pool, it, cur('CurrencyAddModToRare').ops(it, o));
    for (const id of d.addP.keys()) expect(pool.mods.find((m) => m.id === id)!.t).toBe('p');
    const full = mk(byGroup('p').slice(0, 3));
    expect(cur('CurrencyAddModToRare').check(full, o)).not.toBeNull();
  });

  it('greater exaltation adds two mods of different groups', () => {
    const it = mk([byGroup('p')[0]]);
    const o = new Set(['OmenOnExaltAddTwoMods']);
    const d = distribution(pool, it, cur('CurrencyAddModToRare').ops(it, o));
    expect(d.exact).toBe(true);
    for (const x of d.outcomes.slice(0, 2000)) {
      expect(x.added).toHaveLength(2);
      expect(x.added[0].g[0]).not.toBe(x.added[1].g[0]);
    }
    expect(d.outcomes.reduce((a, b) => a + b.p, 0)).toBeCloseTo(1, 6);
  });

  it('chaos: removal is uniform over non-fractured mods; existing groups are excluded', () => {
    const mods = [...byGroup('p').slice(0, 3), ...byGroup('s').slice(0, 3)];
    const it = mk(mods);
    it.mods[0].fractured = true;
    const d = distribution(pool, it, cur('CurrencyRerollRare').ops(it, new Set()));
    expect(d.removeP.has(it.mods[0])).toBe(false);
    for (const m of it.mods.slice(1)) expect(d.removeP.get(m)).toBeCloseTo(1 / 5, 6);
    // the new mod never duplicates a group of mods that stayed
    for (const o of d.outcomes) {
      const groups = o.item.mods.filter((m) => !o.added.includes(m.mod!)).flatMap((m) => m.mod!.g);
      for (const a of o.added) expect(a.g.some((g) => groups.includes(g))).toBe(false);
    }
  });

  it('whittling removes the lowest-level modifier', () => {
    const mods = [...byGroup('p').slice(0, 3), ...byGroup('s').slice(0, 3)];
    const it = mk(mods);
    const d = distribution(pool, it, cur('CurrencyRerollRare').ops(it, new Set(['OmenOnChaosLowestLevelMod'])));
    const lo = Math.min(...mods.map((m) => m.lvl));
    for (const m of d.removeP.keys()) expect(m.mod!.lvl).toBe(lo);
  });

  it('annulment + omen of light removes only desecrated mods', () => {
    const it = mk(byGroup('s').slice(0, 2));
    it.mods[1].desecrated = true;
    const d = distribution(pool, it, cur('CurrencyRemoveMod').ops(it, new Set(['OmenOnAnnulRemoveAbyssMod'])));
    expect([...d.removeP.keys()]).toEqual([it.mods[1]]);
  });

  it('alchemy: 4 mods (Monte Carlo); sinistral alchemy gives 3 prefixes', () => {
    const it = mk([], 'normal');
    const d = distribution(pool, it, cur('CurrencyUpgradeToRare').ops(it, new Set()), 2000);
    expect(d.exact).toBe(false);
    expect(d.outcomes.every((o) => o.item.mods.length === 4 && o.item.rarity === 'rare')).toBe(true);
    const s = sample(pool, it, cur('CurrencyUpgradeToRare').ops(it, new Set(['OmenOnAlchemyMaximumPrefixes'])), rng(3));
    expect(s.item.mods.filter((m) => m.side === 'p')).toHaveLength(3);
  });

  it('success: protected mod lost = failure; wanted tiers counted', () => {
    const it = mk([byGroup('p')[0], byGroup('s')[0]]);
    it.mods[0].keep = true;
    const d = distribution(pool, it, cur('CurrencyRerollRare').ops(it, new Set()));
    expect(successP(d, { want: new Set(pool.mods.map((m) => m.id)), mode: 'any' })).toBeCloseTo(0.5, 6);
    expect(successP(d, { want: new Set(), mode: 'any' })).toBe(0);
  });

  it('bones: gnawed only up to item level 64; full item loses a mod; ancient reveal options are level 40+', () => {
    const full = mk([...byGroup('p').slice(0, 3), ...byGroup('s').slice(0, 3)]);
    expect(cur('AbyssalBenchTicketArmourLow').check(full, new Set())).toMatch(/64/);
    expect(cur('AbyssalBenchTicketJewellery').check(full, new Set())).not.toBeNull();
    const bone = cur('AbyssalBenchTicketArmourHigh');
    expect(bone.check(full, new Set())).toBeNull();
    const d = distribution(pool, full, bone.ops(full, new Set()));
    expect(d.outcomes.every((o) => o.removed.length === 1 && o.item.mods.length === 6)).toBe(true);
    const o = sample(pool, full, bone.ops(full, new Set(['OmenOnAbyssAddSuffixes'])), rng(5));
    const v = o.item.mods.find((m) => m.veiled)! as CMod;
    expect(v.side).toBe('s');
    const r = rng(9);
    for (let i = 0; i < 50; i++) {
      const opts = revealOptions(pool, o.item, v, r);
      expect(opts.length).toBeLessThanOrEqual(3);
      expect(new Set(opts.map((m) => m.g[0])).size).toBe(opts.length);
      for (const m of opts) {
        expect(m.t).toBe('s');
        expect(m.lvl).toBeGreaterThanOrEqual(40);
      }
    }
    const st = revealStats(pool, o.item, v, new Set(pool.mods.map((m) => m.id)), 500);
    expect(st.pAny).toBe(1);
  });

  it('lord omen guarantees a mod of that lord on jewellery', () => {
    const rp = new Pool(data.mods, ring, 0.25);
    const rs = rp.mods.filter((m) => m.d === 0 && m.lvl <= 82);
    const seen = new Set<string>();
    const pick = rs.filter((m) => (seen.has(m.g[0]) ? false : (seen.add(m.g[0]), true)));
    const it: CItem = { base: ring, ilvl: 82, rarity: 'rare', mods: pick.filter((m) => m.t === 'p').slice(0, 2).map((m) => ({ mod: m, side: m.t })) };
    const bone = cur('AbyssalBenchTicketJewellery');
    const o = sample(rp, it, bone.ops(it, new Set(['OmenOnAbyssGuarenteeLichTypeMod1', 'OmenOnAbyssAddSuffixes'])), rng(1));
    const v = o.item.mods.find((m) => m.veiled)!;
    expect(v.veiled!.lord).toBe('Ulaman');
    const opts = revealOptions(rp, o.item, v, rng(2));
    expect(opts.some((m) => m.id.includes('Ulaman'))).toBe(true);
  });

  it('divine: uniform values inside the range', () => {
    const life = data.mods.find((m) => m.id === 'IncreasedLife1')!;
    expect(divineP([{ mod: life, side: 'p' }], 0.5)).toBeCloseTo(0.5, 6);
    expect(divineP([{ mod: life, side: 'p' }], 0)).toBe(1);
  });

  it('russian mod text with ranges', () => {
    const life = data.mods.find((m) => m.id === 'IncreasedLife1')!;
    expect(modText(data, life)).toBe('+(10–19) к максимуму здоровья');
    expect(modText(data, life, [15])).toBe('+15 к максимуму здоровья');
    const regen = data.mods.find((m) => m.st[0][0] === 'base_life_regeneration_rate_per_minute' && m.st.length === 1)!;
    expect(modText(data, regen)).toMatch(/^Регенерация \(\d+(\.\d)?–\d+(\.\d)?\) здоровья в секунду$/);
    expect(modText(data, regen, [regen.st[0][2]])).toBe(`Регенерация ${regen.st[0][2] / 60 % 1 ? (regen.st[0][2] / 60).toFixed(1) : regen.st[0][2] / 60} здоровья в секунду`);
    const req = data.mods.find((m) => m.st[0][0] === 'local_attribute_requirements_+%')!;
    expect(modText(data, req)).toMatch(/^\d+% снижение требований к характеристикам$/);
    const fire = data.mods.find((m) => m.st[0][0] === 'base_fire_damage_resistance_%' && m.st.length === 1)!;
    expect(modText(data, fire)).toMatch(/^\+\(\d+–\d+\)% к сопротивлению огню$/);
  });
});

import { modKind } from '../src/craft/modicons';
describe('modifier type icons', () => {
  it('classifies by tags, falls back to stat ids', () => {
    const by = (id: string) => modKind(data.mods.find((m) => m.id === id)!);
    expect(by('IncreasedLife1')).toBe('life');
    const fire = data.mods.find((m) => m.st.length === 1 && m.st[0][0] === 'base_fire_damage_resistance_%')!;
    expect(modKind(fire)).toBe('fire');
    const allRes = data.mods.find((m) => m.st[0][0] === 'base_resist_all_elements_%');
    if (allRes) expect(modKind(allRes)).toBe('resistance');
    const untagged = data.mods.find((m) => m.id.startsWith('LocalArmourAndStunThreshold'))!;
    expect(modKind(untagged)).toBe('armour');
    const kinds = new Map<string, number>();
    for (const m of data.mods) kinds.set(modKind(m), (kinds.get(modKind(m)) ?? 0) + 1);
    expect((kinds.get('other') ?? 0) / data.mods.length).toBeLessThan(0.1);
  });
});
