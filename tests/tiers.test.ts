import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import type { DataFile } from '../src/types';
import { TierIndex, matchMod, findBaseByName, tierScore } from '../src/tiers';
import { StatMatcher } from '../src/matcher';

let data: DataFile;
let matcher: StatMatcher;
beforeAll(() => {
  data = JSON.parse(fs.readFileSync('public/data/poe2-ru.json', 'utf8'));
  matcher = new StatMatcher(data);
});

const lines = (...t: string[]) => t.map((s) => matcher.match(s)!);
const fmt = (m: ReturnType<typeof matchMod>[number]) => ({
  tier: `T${m.info.tier} из ${m.info.total}`,
  range: m.mod.st.map(([, a, b]) => `${a}–${b}`).join(' и '),
  lvl: m.mod.lvl,
  type: m.mod.t,
});

describe('Guardian Greathelm (Большой шлем стража)', () => {
  let idx: TierIndex;
  beforeAll(() => {
    const [base] = findBaseByName(data, 'Большой шлем стража');
    expect(base.ar).toBe(306);
    idx = new TierIndex(data.mods, base);
  });

  it('hybrid 16% armour + 15 life is one mod T5 of 6', () => {
    const r = matchMod(idx, lines('16% повышение брони', '+15 к максимуму здоровья'));
    expect(r.map(fmt)).toEqual([{ tier: 'T5 из 6', range: '14–20 и 11–19', lvl: 16, type: 'p' }]);
  });
  it('52% armour T5 of 7', () => {
    const r = matchMod(idx, lines('52% повышение брони'));
    expect(r.map(fmt)).toEqual([{ tier: 'T5 из 7', range: '43–55', lvl: 35, type: 'p' }]);
  });
  it('+96 life T5 of 10', () => {
    const r = matchMod(idx, lines('+96 к максимуму здоровья'));
    expect(r.map(fmt)).toEqual([{ tier: 'T5 из 10', range: '80–99', lvl: 38, type: 'p' }]);
  });
  it('higher tier: +96 life', () => {
    const v = [
      matchMod(idx, lines('16% повышение брони', '+15 к максимуму здоровья'))[0],
      matchMod(idx, lines('52% повышение брони'))[0],
      matchMod(idx, lines('+96 к максимуму здоровья'))[0],
    ];
    const best = v.reduce((a, b) => (tierScore(b) > tierScore(a) ? b : a));
    expect(best.mod.st[0][0]).toBe('base_maximum_life');
  });
});

describe('Gladiatorial Helm (Шлем гладиатора)', () => {
  let idx: TierIndex;
  beforeAll(() => {
    const [base] = findBaseByName(data, 'Шлем гладиатора');
    expect([base.ar, base.ev]).toEqual([206, 187]);
    idx = new TierIndex(data.mods, base);
  });
  it('+40 life T7 of 10', () => {
    expect(matchMod(idx, lines('+40 к максимуму здоровья')).map(fmt)).toEqual([{ tier: 'T7 из 10', range: '40–59', lvl: 24, type: 'p' }]);
  });
  it('+339 accuracy T3 of 9 (global accuracy on armour)', () => {
    const r = matchMod(idx, lines('+339 к меткости'));
    expect(r.map(fmt)).toEqual([{ tier: 'T3 из 9', range: '237–346', lvl: 58, type: 'p' }]);
    expect(r[0].trade[0].ex).toBe('explicit.stat_803737631');
  });
  it('19% rarity is the prefix T1 of 3', () => {
    expect(matchMod(idx, lines('19% повышение редкости найденных предметов')).map(fmt)).toEqual([
      { tier: 'T1 из 3', range: '16–19', lvl: 47, type: 'p' },
    ]);
  });
  it('higher tier: 19% rarity', () => {
    const v = ['+40 к максимуму здоровья', '+339 к меткости', '19% повышение редкости найденных предметов'].map((t) => matchMod(idx, lines(t))[0]);
    const best = v.reduce((a, b) => (tierScore(b) > tierScore(a) ? b : a));
    expect(best.mod.st[0][0]).toBe('base_item_found_rarity_+%');
  });
});
