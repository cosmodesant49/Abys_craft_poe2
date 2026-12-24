import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { toFilterText, parseFilter, matchItem, type ProbeItem } from '../src/filter/model';
import { defaultRules, tierOf, TIERS, type FilterData } from '../src/filter/defaults';
import { fmtChaos } from '../src/filter/page';

const fd: FilterData = JSON.parse(fs.readFileSync('public/data/filter-ru.json', 'utf8'));
const probe = (p: Partial<ProbeItem>): ProbeItem => ({ base: '', rarity: 'Normal', ilvl: 82, area: 80, stack: 1, quality: 0, ...p });
const item = (pred: (c?: number) => boolean) => fd.groups.flatMap((g) => g.items).find((i) => pred(i.chaos))!;

describe('filter data', () => {
  it('has prices, rates and Russian names', () => {
    expect(fd.rates.chaos).toBeGreaterThan(1);
    expect(fd.groups.length).toBeGreaterThan(5);
    const cur = fd.groups.find((g) => g.key === 'Currency')!;
    const exalt = cur.items.find((i) => i.en === 'Exalted Orb')!;
    expect(exalt.ru).toBe('Сфера возвышения');
    expect(exalt.cls).toBe('Stackable Currency');
    expect(exalt.chaos).toBeGreaterThan(0);
    expect(fd.curChaos.CurrencyAddModToRare).toBe(exalt.chaos);
  });
});

describe('default rules', () => {
  it('tiers by price; every priced item is in exactly one tier rule', () => {
    const rules = defaultRules(fd, 2);
    const tierRules = rules.filter((r) => r.tier);
    expect(tierRules.map((r) => r.tier)).toEqual(TIERS.map((t) => t.key));
    const all = fd.groups.flatMap((g) => g.items.map((i) => i.en)).filter((n) => !/ \(Level \d+\)$/.test(n));
    const inTiers = tierRules.flatMap((r) => r.conds[0].vals);
    expect(new Set(inTiers).size).toBe(new Set(all).size);
    expect(tierOf(30)).toBe('S');
    expect(tierOf(0.01)).toBe('E');
    expect(tierOf(undefined)).toBe('C');
  });

  it('expensive currency is shown loudly, cheap one hidden on strict', () => {
    const rich = item((c) => (c ?? 0) >= 20);
    const cheap = item((c) => c !== undefined && c < 0.05);
    for (const strict of [0, 5]) {
      const rules = defaultRules(fd, strict);
      const m = matchItem(rules, probe({ base: rich.en, cls: rich.cls }));
      expect(m.show).toBe(true);
      expect(m.rule?.tier).toBe('S');
      expect(m.style.beam).toBeDefined();
    }
    expect(matchItem(defaultRules(fd, 0), probe({ base: cheap.en, cls: cheap.cls })).show).toBe(true);
    expect(matchItem(defaultRules(fd, 2), probe({ base: cheap.en, cls: cheap.cls })).show).toBe(false);
  });

  it('uncut gems: tiered by item level, never by a "(Level N)" name', () => {
    const rules = defaultRules(fd, 3);
    expect(toFilterText(rules, [])).not.toContain('(Level ');
    const m = matchItem(rules, probe({ base: 'Uncut Skill Gem', cls: 'Uncut Skill Gems', ilvl: 20 }));
    expect(m.rule?.title).toContain('19–20');
  });

  it('BaseType uses exact match (Exalted Orb != Greater Exalted Orb)', () => {
    const rules = defaultRules(fd, 2);
    const m1 = matchItem(rules, probe({ base: 'Exalted Orb', cls: 'Stackable Currency' }));
    const m2 = matchItem(rules, probe({ base: 'Greater Exalted Orb', cls: 'Stackable Currency' }));
    const price = (n: string) => fd.groups.flatMap((x) => x.items).find((i) => i.en === n)?.chaos;
    expect(m1.rule?.tier).toBe(pinnedTier('Exalted Orb', price('Exalted Orb')));
    expect(m2.rule?.tier).toBe(pinnedTier('Greater Exalted Orb', price('Greater Exalted Orb')));
    // a non-pinned name that contains another name is still matched exactly
    const m3 = matchItem(rules, probe({ base: 'Perfect Exalted Orb', cls: 'Stackable Currency' }));
    expect(m3.rule?.tier).toBe(pinnedTier('Perfect Exalted Orb', price('Perfect Exalted Orb')));
  });

  it('equipment: strictness hides normal/magic in maps, campaign keeps them', () => {
    const strict = defaultRules(fd, 3);
    const helmet = { base: 'Guardian Greathelm', cls: 'Helmets' };
    expect(matchItem(strict, probe({ ...helmet, rarity: 'Magic', area: 80 })).show).toBe(false);
    expect(matchItem(strict, probe({ ...helmet, rarity: 'Magic', area: 30 })).show).toBe(false);
    expect(matchItem(defaultRules(fd, 1), probe({ ...helmet, rarity: 'Magic', area: 30 })).show).toBe(true);
    const dearBase = fd.uniqueBases.find((b) => b.max >= 5)!.base;
    expect(matchItem(strict, probe({ base: dearBase, rarity: 'Unique' })).show).toBe(true);
    expect(matchItem(strict, probe({ base: 'Ruby Ring', cls: 'Rings', rarity: 'Rare', area: 80, ilvl: 70 })).show).toBe(true);
  });
});

describe('filter text', () => {
  it('export -> import keeps rules and styles', () => {
    const rules = defaultRules(fd, 2);
    const text = toFilterText(rules, ['test']);
    expect(text).toMatch(/^# test/);
    expect(text).toMatch(/BaseType == "Exalted Orb"|"Exalted Orb"/);
    expect(text).toMatch(/SetFontSize 45/);
    expect(text).toMatch(/MinimapIcon 0 Red Star/);
    expect(text).toMatch(/PlayEffect Red\n/);
    const back = parseFilter(text);
    const nonEmpty = rules.filter((r) => !r.conds.some((c) => c.key === 'BaseType' && !c.vals.length));
    expect(back).toHaveLength(nonEmpty.length);
    expect(back.map((r) => r.action)).toEqual(nonEmpty.map((r) => r.action));
    expect(back[0].style).toEqual(nonEmpty[0].style);
    expect(back[0].conds[0].vals).toEqual(nonEmpty[0].conds[0].vals);
    expect(back[0].title).toBe(nonEmpty[0].title);
  });

  it('parses a hand-written filter with comments, operators, unknown lines and Continue', () => {
    const text = `#=== Currency ===
# Divine
Show # inline comment
    Class == "Stackable Currency"
    BaseType == "Divine Orb" "Mirror of Kalandra"
    SetFontSize 45
    SetTextColor 255 0 0
    PlayAlertSound 6 300
    MinimapIcon 0 Red Star
    PlayEffect Red Temp
    CustomAlertSound "divine.mp3"
Show
    Rarity <= Magic
    SetBackgroundColor 0 0 0 100
    Continue
Hide
    AreaLevel >= 65
`;
    const r = parseFilter(text);
    expect(r).toHaveLength(3);
    expect(r[0].title).toBe('Divine');
    expect(r[0].conds[1]).toEqual({ key: 'BaseType', op: '==', vals: ['Divine Orb', 'Mirror of Kalandra'] });
    expect(r[0].style).toMatchObject({ font: 45, text: [255, 0, 0, 255], sound: { id: 6, vol: 300 }, icon: { size: 0, colour: 'Red', shape: 'Star' }, beam: { colour: 'Red', temp: true } });
    expect(r[0].extra).toEqual(['CustomAlertSound "divine.mp3"']);
    expect(r[1].cont).toBe(true);
    expect(r[1].style.bg).toEqual([0, 0, 0, 100]);
    // Continue: style of rule 2 merges, final decision by rule 3
    const m = matchItem(r, probe({ base: 'Iron Ring', cls: 'Rings', rarity: 'Magic', area: 70 }));
    expect(m.show).toBe(false);
    expect(m.chain).toHaveLength(2);
    expect(m.style.bg).toEqual([0, 0, 0, 100]);
    expect(toFilterText(r, [])).toContain('CustomAlertSound "divine.mp3"');
  });

  it('chaos formatting', () => {
    expect(fmtChaos(1234.5)).toBe('≈1 235 хаос.');
    expect(fmtChaos(2.34)).toBe('≈2,3 хаос.');
    expect(fmtChaos(0.083)).toBe('≈0,08 хаос.');
    expect(fmtChaos(0.001)).toBe('≈<0,01 хаос.');
    expect(fmtChaos(undefined)).toBe('');
  });
});

import { PINNED, UNIQUE_MIN, pinnedTier } from '../src/filter/defaults';
describe('owner preset and uniques', () => {
  it('import keeps the title of every rule', () => {
    const rules = defaultRules(fd, 2);
    const back = parseFilter(toFilterText(rules, ['x']));
    const nonEmpty = rules.filter((r) => !r.conds.some((c) => c.key === 'BaseType' && !c.vals.length));
    expect(back.map((r) => r.title)).toEqual(nonEmpty.map((r) => r.title));
    expect(back.map((r) => r.cat)).toEqual(nonEmpty.map((r) => r.cat));
  });

  it('pinned items are lifted to B, never demoted', () => {
    expect(PINNED['Exalted Orb']).toBe('B');
    expect(pinnedTier('Exalted Orb', 0.01)).toBe('B');
    expect(pinnedTier('Exalted Orb', 100)).toBe('S');
    const m = matchItem(defaultRules(fd, 2), probe({ base: 'Exalted Orb', cls: 'Stackable Currency' }));
    expect(m.show).toBe(true);
    expect(m.rule?.tier).toBe('B');
  });

  it('semistrict: waystones from tier 15, rares hidden except jewellery and ilvl 82+', () => {
    const r = defaultRules(fd, 2);
    const way = (t: number) => matchItem(r, probe({ base: 'Waystone', cls: 'Waystones', waystoneTier: t })).show;
    expect([way(5), way(14), way(15)]).toEqual([false, false, true]);
    expect(matchItem(r, probe({ base: 'X', cls: 'Helmets', rarity: 'Rare', ilvl: 70 })).show).toBe(false);
    expect(matchItem(r, probe({ base: 'X', cls: 'Helmets', rarity: 'Rare', ilvl: 82 })).show).toBe(true);
    expect(matchItem(r, probe({ base: 'X', cls: 'Rings', rarity: 'Rare', ilvl: 60 })).show).toBe(true);
  });

  it('uniques: a base is shown only if some unique on it costs 5+ chaos', () => {
    expect(fd.uniqueBases.length).toBeGreaterThan(100);
    const dear = fd.uniqueBases.find((b) => b.max >= UNIQUE_MIN)!;
    const cheap = fd.uniqueBases.find((b) => b.max < UNIQUE_MIN)!;
    const r = defaultRules(fd, 2);
    expect(matchItem(r, probe({ base: dear.base, rarity: 'Unique' })).show).toBe(true);
    expect(matchItem(r, probe({ base: cheap.base, rarity: 'Unique' })).show).toBe(false);
    expect(matchItem(r, probe({ base: 'Unknown Base', rarity: 'Unique' })).show).toBe(false);
    // soft filter still shows every unique
    expect(matchItem(defaultRules(fd, 0), probe({ base: cheap.base, rarity: 'Unique' })).show).toBe(true);
    expect(fd.uniqueBases.flatMap((b) => b.uniques).some((u) => /^[A-Z_ ]+$/.test(u.en))).toBe(false);
    expect(dear.uniques[0].ru).toBeTruthy();
  });
});
