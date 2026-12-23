import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import type { DataFile } from '../src/types';
import { Analyzer, type ItemInput, type Settings } from '../src/analyze';
import { buildQuery } from '../src/trade';

let an: Analyzer;
beforeAll(() => {
  an = new Analyzer(JSON.parse(fs.readFileSync('public/data/poe2-ru.json', 'utf8')) as DataFile);
});
const S: Settings = { runePct: 18, quality: 20, goal: 'survive', league: 'Conquerors of Wraeclast', host: 'ru', minFactor: 0.9 };

export const GREATHELM: ItemInput = {
  baseName: 'Большой шлем стража',
  classRu: 'Шлем',
  shown: { ar: 713 },
  quality: 0,
  req: { lvl: 62, str: 86 },
  props: [
    '+196 к броне',
    '42% повышение брони',
    '+38 к максимуму маны',
    '+27% к сопротивлению огню',
    '+30% к сопротивлению холоду',
    '+43% брони также применяется к получаемому урону от стихий',
  ],
  variants: [['16% повышение брони', '+15 к максимуму здоровья'], ['52% повышение брони'], ['+96 к максимуму здоровья']],
};

export const GLADIATOR: ItemInput = {
  classRu: 'Шлем',
  shown: { ar: 567, ev: 519 },
  quality: 0,
  req: { lvl: 80, str: 63, dex: 63 },
  props: [
    '+79 к броне',
    '+74 к уклонению',
    '99% повышение брони и уклонения',
    '+28% к сопротивлению огню',
    '+35% к сопротивлению холоду',
    '+39% брони также применяется к получаемому урону от стихий',
  ],
  variants: [['+40 к максимуму здоровья'], ['+339 к меткости'], ['19% повышение редкости найденных предметов']],
};

const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(2);

describe('screenshot 1: Guardian Greathelm', () => {
  it('armour with 20% quality and 18% rune', () => {
    const a = an.analyze(GREATHELM, S);
    expect(a.base?.ar).toBe(306);
    near(a.current.ar, 713);
    const ar = a.variants.map((v) => v.defences.ar);
    near(ar[0], 1060);
    near(ar[1], 1277);
    near(ar[2], 964);
    expect(a.bestTier).toBe(2);
    expect(a.variants.map((v) => `T${v.best!.info.tier} из ${v.best!.info.total}`)).toEqual(['T5 из 6', 'T5 из 7', 'T5 из 10']);
  });
  it('property tiers are recognised, nothing suspicious', () => {
    const a = an.analyze(GREATHELM, S);
    expect(a.props.every((p) => p.match)).toBe(true);
    expect(a.props.filter((p) => p.suspicious).map((p) => p.text)).toEqual([]);
  });
  it('trade link: one elemental resistance total, count groups, armour min', () => {
    const a = an.analyze(GREATHELM, S);
    const url = new URL(a.variants[2].trade!);
    expect(url.host).toBe('ru.pathofexile.com');
    expect(url.pathname).toBe('/trade2/search/poe2/Conquerors%20of%20Wraeclast');
    const q = JSON.parse(url.searchParams.get('q')!);
    const and = q.query.stats.find((s: any) => s.type === 'and');
    expect(and.filters).toEqual([
      { id: 'pseudo.pseudo_total_mana', value: { min: 34 } },
      { id: 'pseudo.pseudo_total_elemental_resistance', value: { min: 51 } },
      { id: 'pseudo.pseudo_total_life', value: { min: 86 } },
    ]);
    const count = q.query.stats.filter((s: any) => s.type === 'count');
    expect(count).toEqual([
      {
        type: 'count',
        value: { min: 1 },
        filters: [
          { id: 'explicit.stat_3362812763', value: { min: 38 } },
          { id: 'desecrated.stat_3362812763', value: { min: 38 } },
        ],
      },
    ]);
    expect(q.query.filters.equipment_filters.filters).toEqual({ ar: { min: 867 }, rune_sockets: { min: 1 } });
    expect(q.query.filters.type_filters.filters).toEqual({
      rarity: { option: 'nonunique' },
      category: { option: 'armour.helmet' },
      quality: { min: 20 },
    });
  });
  it('wide search: no quality, 80%', () => {
    const a = an.analyze(GREATHELM, S);
    const q = JSON.parse(new URL(a.variants[2].tradeWide!).searchParams.get('q')!);
    expect(q.query.filters.type_filters.filters.quality).toBeUndefined();
    expect(q.query.filters.equipment_filters.filters.ar.min).toBe(Math.floor(964 * 0.8));
  });
});

describe('screenshot 2: Gladiatorial Helm (base name cut off)', () => {
  it('base found from armour/evasion and requirements', () => {
    const a = an.analyze(GLADIATOR, S);
    expect(a.baseCandidates.map((b) => b.ru)).toEqual(['Шлем гладиатора']);
    near(a.current.ar, 567);
    near(a.current.ev, 519);
  });
  it('all variants: armour ≈742, evasion ≈679; higher tier = rarity', () => {
    const a = an.analyze(GLADIATOR, S);
    for (const v of a.variants) {
      near(v.defences.ar, 742);
      near(v.defences.ev, 679);
    }
    expect(a.variants.map((v) => `T${v.best!.info.tier} из ${v.best!.info.total}`)).toEqual(['T7 из 10', 'T3 из 9', 'T1 из 3']);
    expect(a.bestTier).toBe(2);
  });
});

describe('trade query', () => {
  it('local defence stats are not stat filters', () => {
    const q = buildQuery({
      host: 'www',
      league: 'Standard',
      stats: [{ stat: 'local_base_physical_damage_reduction_rating', value: 100, ex: 'explicit.stat_3484657501' }],
      defences: { ar: 100, ev: 0, es: 0 },
      minFactor: 0.9,
    });
    expect(q.query.stats).toEqual([]);
  });
});
