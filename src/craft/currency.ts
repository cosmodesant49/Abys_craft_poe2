// Currency, essences, bones and omens -> engine operations.
// Minimum modifier levels and bone limits: poe2db item pages (Greater/Perfect orbs, bones).
import type { ModRow } from '../types';
import { type CItem, type Op, type Side, type Lord, sideOpen, SIDE_LIMIT } from './engine';

export type CurGroup = 'orb' | 'essence' | 'bone' | 'other';

export interface Omen {
  id: string;
  /** short Russian effect description (ours) */
  hint: string;
}

export interface Currency {
  /** id in data.cur (Russian name) */
  id: string;
  group: CurGroup;
  /** short Russian effect description (ours) */
  hint: string;
  omens: Omen[];
  /** null when usable, else reason */
  check(it: CItem, omens: Set<string>, ess?: ModRow): string | null;
  ops(it: CItem, omens: Set<string>, ess?: ModRow): Op[];
  /** essence: player picks the guaranteed mod */
  needsMod?: boolean;
  /** Divine Orb: values only */
  divine?: boolean;
}

const total = (it: CItem) => it.mods.length;
const hasDesecrated = (it: CItem) => it.mods.some((m) => m.desecrated || m.veiled);
const removableCount = (it: CItem) => it.mods.filter((m) => !m.fractured).length;
const sidesFrom = (o: Set<string>, pre: string, suf: string): Side[] | undefined =>
  o.has(pre) ? ['p'] : o.has(suf) ? ['s'] : undefined;

// ---- omens (ids from game data; hints are our own wording)
const O = {
  exTwo: { id: 'OmenOnExaltAddTwoMods', hint: 'добавит два свойства' },
  exPre: { id: 'OmenOnExaltAddPrefixes', hint: 'только префиксы' },
  exSuf: { id: 'OmenOnExaltAddSuffixes', hint: 'только суффиксы' },
  exHom: { id: 'OmenOnExaltAddExistingModType', hint: 'того же типа, что уже есть' },
  rgPre: { id: 'OmenOnRegalPrefix', hint: 'только префикс' },
  rgSuf: { id: 'OmenOnRegalSuffix', hint: 'только суффикс' },
  rgHom: { id: 'OmenOnRegalAddExistingModType', hint: 'того же типа, что уже есть' },
  chLow: { id: 'OmenOnChaosLowestLevelMod', hint: 'уберёт свойство самого низкого уровня' },
  chPre: { id: 'OmenOnChaosPrefix', hint: 'уберёт только префикс' },
  chSuf: { id: 'OmenOnChaosSuffix', hint: 'уберёт только суффикс' },
  anTwo: { id: 'OmenOnAnnulRemoveTwoMods', hint: 'уберёт два свойства' },
  anPre: { id: 'OmenOnAnnulRemovePrefixes', hint: 'только префиксы' },
  anSuf: { id: 'OmenOnAnnulRemoveSuffixes', hint: 'только суффиксы' },
  anLight: { id: 'OmenOnAnnulRemoveAbyssMod', hint: 'только очернённые' },
  alPre: { id: 'OmenOnAlchemyMaximumPrefixes', hint: 'максимум префиксов' },
  alSuf: { id: 'OmenOnAlchemyMaximumSuffixes', hint: 'максимум суффиксов' },
  esPre: { id: 'OmenOnPerfectEssencePrefix', hint: 'уберёт только префикс' },
  esSuf: { id: 'OmenOnPerfectEssenceSuffix', hint: 'уберёт только суффикс' },
  nePre: { id: 'OmenOnAbyssAddPrefixes', hint: 'неизвестное свойство — префикс' },
  neSuf: { id: 'OmenOnAbyssAddSuffixes', hint: 'неизвестное свойство — суффикс' },
  lord1: { id: 'OmenOnAbyssGuarenteeLichTypeMod1', hint: 'гарантирует свойство Уламана (оружие, бижутерия)' },
  lord2: { id: 'OmenOnAbyssGuarenteeLichTypeMod2', hint: 'гарантирует свойство Аманаму (оружие, бижутерия)' },
  lord3: { id: 'OmenOnAbyssGuarenteeLichTypeMod3', hint: 'гарантирует свойство Кургала (оружие, бижутерия)' },
} satisfies Record<string, Omen>;
export const ECHOES: Omen = { id: 'OmenOnAbyssRerollOptions', hint: 'можно один раз перебросить варианты' };

const TIER_SUFFIX = ['', '2', '3'];
const tierName = ['обычная', 'большая', 'совершенная'];

function addOrb(i: number): Currency[] {
  const out: Currency[] = [];
  // Transmutation / Augmentation: Greater 44, Perfect 70
  const tmMin = [0, 44, 70][i];
  out.push({
    id: 'CurrencyUpgradeToMagic' + TIER_SUFFIX[i],
    group: 'orb',
    hint: `обычный → магический с 1 свойством${tmMin ? `, уровень свойства от ${tmMin}` : ''}`,
    omens: [],
    check: (it) => (it.rarity !== 'normal' ? 'нужен обычный (белый) предмет' : null),
    ops: () => [{ op: 'rarity', to: 'magic' }, { op: 'add', minLvl: tmMin }],
  });
  out.push({
    id: 'CurrencyAddModToMagic' + TIER_SUFFIX[i],
    group: 'orb',
    hint: `добавит свойство магическому предмету${tmMin ? `, уровень от ${tmMin}` : ''}`,
    omens: [],
    check: (it) => (it.rarity !== 'magic' ? 'нужен магический предмет' : total(it) >= 2 ? 'на магическом уже 2 свойства' : null),
    ops: () => [{ op: 'add', minLvl: tmMin }],
  });
  // Regal / Exalted / Chaos: Greater 35, Perfect 50
  const rgMin = [0, 35, 50][i];
  out.push({
    id: 'CurrencyUpgradeMagicToRare' + TIER_SUFFIX[i],
    group: 'orb',
    hint: `магический → редкий, +1 свойство${rgMin ? `, уровень от ${rgMin}` : ''}`,
    omens: [O.rgPre, O.rgSuf, O.rgHom],
    check: (it) => (it.rarity !== 'magic' ? 'нужен магический предмет' : null),
    ops: (_it, o) => [{ op: 'rarity', to: 'rare' }, { op: 'add', minLvl: rgMin, sides: sidesFrom(o, O.rgPre.id, O.rgSuf.id), homog: o.has(O.rgHom.id) }],
  });
  out.push({
    id: 'CurrencyAddModToRare' + TIER_SUFFIX[i],
    group: 'orb',
    hint: `добавит свойство редкому предмету${rgMin ? `, уровень от ${rgMin}` : ''}`,
    omens: [O.exTwo, O.exPre, O.exSuf, O.exHom],
    check: (it, o) => {
      if (it.rarity !== 'rare') return 'нужен редкий предмет';
      const s = sidesFrom(o, O.exPre.id, O.exSuf.id) ?? ['p', 's'];
      return s.some((x) => sideOpen(it, x)) ? null : 'нет свободного места';
    },
    ops: (_it, o) => {
      const add: Op = { op: 'add', minLvl: rgMin, sides: sidesFrom(o, O.exPre.id, O.exSuf.id), homog: o.has(O.exHom.id) };
      return o.has(O.exTwo.id) ? [add, add] : [add];
    },
  });
  out.push({
    id: 'CurrencyRerollRare' + TIER_SUFFIX[i],
    group: 'orb',
    hint: `уберёт случайное свойство и добавит новое${rgMin ? ` (уровень от ${rgMin})` : ''}`,
    omens: [O.chLow, O.chPre, O.chSuf],
    check: (it) => (it.rarity !== 'rare' ? 'нужен редкий предмет' : removableCount(it) ? null : 'нечего убирать'),
    ops: (_it, o) => [
      { op: 'remove', n: 1, sides: sidesFrom(o, O.chPre.id, O.chSuf.id), only: o.has(O.chLow.id) ? 'lowest' : undefined },
      { op: 'add', minLvl: rgMin },
    ],
  });
  return out;
}

const ORBS: Currency[] = [
  ...[0, 1, 2].flatMap(addOrb),
  {
    id: 'CurrencyUpgradeToRare',
    group: 'orb',
    hint: 'обычный → редкий с 4 случайными свойствами',
    omens: [O.alPre, O.alSuf],
    check: (it) => (it.rarity !== 'normal' ? 'нужен обычный (белый) предмет' : null),
    ops: (_it, o) => {
      const add = (s?: Side[]): Op => ({ op: 'add', sides: s });
      if (o.has(O.alPre.id)) return [{ op: 'rarity', to: 'rare' }, add(['p']), add(['p']), add(['p']), add(['s'])];
      if (o.has(O.alSuf.id)) return [{ op: 'rarity', to: 'rare' }, add(['s']), add(['s']), add(['s']), add(['p'])];
      return [{ op: 'rarity', to: 'rare' }, add(), add(), add(), add()];
    },
  },
  {
    id: 'CurrencyRemoveMod',
    group: 'orb',
    hint: 'уберёт случайное свойство',
    omens: [O.anTwo, O.anPre, O.anSuf, O.anLight],
    check: (it) => (it.rarity === 'normal' ? 'нужен магический или редкий' : removableCount(it) ? null : 'нечего убирать'),
    ops: (_it, o) => [
      { op: 'remove', n: o.has(O.anTwo.id) ? 2 : 1, sides: sidesFrom(o, O.anPre.id, O.anSuf.id), only: o.has(O.anLight.id) ? 'desecrated' : undefined },
    ],
  },
  {
    id: 'CurrencyFractureRare',
    group: 'orb',
    hint: 'закрепит (расколет) случайное свойство; нужно 4+ свойства',
    omens: [],
    check: (it) =>
      it.rarity !== 'rare' ? 'нужен редкий предмет' : it.mods.some((m) => m.fractured) ? 'уже есть расколотое свойство' : total(it) < 4 ? 'нужно не меньше 4 свойств' : null,
    ops: () => [{ op: 'fracture' }],
  },
  {
    id: 'CurrencyModValues',
    group: 'orb',
    hint: 'перебросит значения свойств (тиры не меняются)',
    omens: [],
    divine: true,
    check: (it) => (it.mods.some((m) => m.mod) ? null : 'нет свойств'),
    ops: () => [],
  },
];

// ---- essences: the guaranteed mod per essence is not in open data, the player picks it
const ESS_KINDS = ['Life', 'Mana', 'Defences', 'Physical', 'Fire', 'Cold', 'Lightning', 'Chaos', 'Attack', 'Caster', 'Speed', 'Attribute', 'Critical', 'FireResist'];
function essences(): Currency[] {
  const out: Currency[] = [];
  for (const pre of ['Lesser', '', 'Greater'])
    for (const k of ESS_KINDS)
      out.push({
        id: `Currency${pre}Essence${k}`,
        group: 'essence',
        hint: 'магический → редкий + выбранное гарантированное свойство',
        omens: [],
        needsMod: true,
        check: (it, _o, m) => (it.rarity !== 'magic' ? 'нужен магический предмет' : m && !sideOpen({ ...it, rarity: 'rare' }, m.t) ? 'нет места' : null),
        ops: (_it, _o, m) => (m ? [{ op: 'rarity', to: 'rare' }, { op: 'fixed', mod: m }] : []),
      });
  const removeThenFixed: Currency['ops'] = (it, o, m) => {
    if (!m) return [];
    const omenSides = sidesFrom(o, O.esPre.id, O.esSuf.id);
    // if the guaranteed mod's side is full, the removed mod must free that side
    const full = it.mods.filter((x) => x.side === m.t).length >= SIDE_LIMIT.rare;
    return [{ op: 'remove', n: 1, sides: omenSides ?? (full ? [m.t] : undefined) }, { op: 'fixed', mod: m }];
  };
  for (const k of [...ESS_KINDS.map((k) => `CurrencyPerfectEssence${k}`), ...['Hysteria', 'Delirium', 'Horror', 'Insanity'].map((k) => `CurrencyCorruptedEssence${k}`)])
    out.push({
      id: k,
      group: 'essence',
      hint: 'уберёт случайное свойство и добавит выбранное гарантированное',
      omens: [O.esPre, O.esSuf],
      needsMod: true,
      check: (it) => (it.rarity !== 'rare' ? 'нужен редкий предмет' : removableCount(it) ? null : 'нечего убирать'),
      ops: removeThenFixed,
    });
  return out;
}

// ---- bones (desecration). Gnawed: item level up to 64; Ancient: modifier level 40+ (poe2db)
export type BoneKind = 'Weapon' | 'Armour' | 'Jewellery';
export function boneKind(it: CItem): BoneKind | null {
  const t = it.base.tags;
  if (t.includes('amulet') || t.includes('ring') || t.includes('belt')) return 'Jewellery';
  if (t.includes('armour')) return 'Armour';
  if (t.includes('weapon') || t.includes('quiver') || t.includes('onehand') || t.includes('twohand')) return 'Weapon';
  return null;
}
const BONE_HINT: Record<BoneKind, string> = { Weapon: 'оружие или колчан', Armour: 'броня', Jewellery: 'амулет, кольцо или пояс' };
function bones(): Currency[] {
  const out: Currency[] = [];
  for (const kind of ['Weapon', 'Armour', 'Jewellery'] as BoneKind[])
    for (const [suffix, minLvl, maxIlvl] of [['Low', 0, 64], ['', 0, 0], ['High', 40, 0]] as const)
      out.push({
        id: `AbyssalBenchTicket${kind}${suffix}`,
        group: 'bone',
        hint: `добавит неизвестное очернённое свойство (${BONE_HINT[kind]})${maxIlvl ? `, предмет до ${maxIlvl} ур.` : ''}${minLvl ? `, варианты уровня ${minLvl}+` : ''}`,
        omens: [O.nePre, O.neSuf, ...(kind !== 'Armour' ? [O.lord1, O.lord2, O.lord3] : [])],
        check: (it) => {
          if (boneKind(it) !== kind) return `подходит только для: ${BONE_HINT[kind]}`;
          if (it.rarity !== 'rare') return 'нужен редкий предмет';
          if (maxIlvl && it.ilvl > maxIlvl) return `уровень предмета больше ${maxIlvl}`;
          if (hasDesecrated(it)) return 'на предмете уже есть очернённое свойство';
          return null;
        },
        ops: (_it, o) => {
          const lord: Lord | undefined = o.has(O.lord1.id) ? 'Ulaman' : o.has(O.lord2.id) ? 'Amanamu' : o.has(O.lord3.id) ? 'Kurgal' : undefined;
          return [{ op: 'veil', minLvl, sides: sidesFrom(o, O.nePre.id, O.neSuf.id), lord }];
        },
      });
  return out;
}

export const CURRENCIES: Currency[] = [...ORBS, ...essences(), ...bones()];
export const TIER_NAMES = tierName;
