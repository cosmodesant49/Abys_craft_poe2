// Our own default rule set: stackables tiered by poe.ninja price, then uniques, waystones, gems, jewels,
// flasks, equipment by rarity, catch-all. Strictness decides what is hidden.
import type { Rule, Style, Cond } from './model';

export interface FilterItem { en: string; ru: string; cls?: string; ic?: string; chaos?: number }
export interface UniqueBase {
  base: string;
  baseRu: string;
  ic?: string;
  max: number;
  uniques: { en: string; ru: string; chaos: number; qty: number; ic?: string }[];
}
export interface FilterData {
  built: string;
  league: string;
  source: string;
  rates: { chaos: number; exalted: number };
  groups: { key: string; ru: string; items: FilterItem[] }[];
  classes: Record<string, string>;
  curChaos: Record<string, number>;
  uniqueBases: UniqueBase[];
  uniqueSource: string;
}

export const STRICTNESS = ['Мягкий', 'Обычный', 'Полустрогий', 'Строгий', 'Очень строгий', 'Убер-строгий'];

/** tier -> minimal price in chaos (1 divine is ~25 chaos at the time of writing; thresholds are ours) */
export const TIERS: { key: string; min: number; ru: string; hideFrom: number }[] = [
  { key: 'S', min: 20, ru: 'S — от 20 хаосов', hideFrom: 99 },
  { key: 'A', min: 5, ru: 'A — от 5 хаосов', hideFrom: 99 },
  { key: 'B', min: 1, ru: 'B — от 1 хаоса', hideFrom: 99 },
  { key: 'C', min: 0.25, ru: 'C — от 0,25 хаоса', hideFrom: 2 },
  { key: 'D', min: 0.05, ru: 'D — от 0,05 хаоса', hideFrom: 2 },
  { key: 'E', min: -1, ru: 'E — дешевле', hideFrom: 2 },
];
/** items always placed in a tier regardless of price — the site owner's own picks (from their filter) */
export const PINNED: Record<string, string> = Object.fromEntries(
  [
    'Exalted Orb', 'Greater Exalted Orb', 'Greater Orb of Augmentation', 'Greater Orb of Transmutation', 'Vaal Orb', "Gemcutter's Prism",
    'Omen of the Ancients', 'Omen of Greater Exaltation', 'Preserved Rib', 'Preserved Jawbone',
    "Atziri's Soul Core of Inoculation", "Tacati's Soul Core of Affliction", "Jiquani's Soul Core of Thundering", "Topotante's Soul Core of Dampening",
    "Citaqualotl's Soul Core of Foulness", "Jiquani's Soul Core of Automation", "Hayoxi's Soul Core of Heatproofing", "Zalatl's Soul Core of Insulation",
    "Cholotl's Soul Core of War", "Xipocado's Soul Core of Dominion",
    'Twilight Reliquary Key', 'Simulacrum Splinter', 'Call of the Shadows', 'Breach Splinter', 'Greater Iron Rune',
  ].map((n) => [n, 'B']),
);
/** uniques: show a base only if at least one unique on it is worth this much (chaos) */
export const UNIQUE_MIN = 5;
export const UNIQUE_TOP = 20;
/** unpriced items go here */
export const UNPRICED_TIER = 'C';

/** names with a level suffix are price variants of one base, not BaseType values */
export const LEVELED = / \(Level \d+\)$/;

/** pinned items are lifted to their tier but never pushed below their price tier */
export function pinnedTier(en: string, chaos: number | undefined): string {
  const byPrice = tierOf(chaos);
  const pin = PINNED[en];
  if (!pin) return byPrice;
  const order = TIERS.map((t) => t.key);
  return order.indexOf(pin) < order.indexOf(byPrice) ? pin : byPrice;
}

export function tierOf(chaos: number | undefined): string {
  if (chaos === undefined) return UNPRICED_TIER;
  return TIERS.find((t) => chaos >= t.min)!.key;
}

/** NeverSink custom sound (Optional: the game falls back to PlayAlertSound if the file is not next to the filter) */
function ns(file: string, vol: number): Style['custom'] {
  return { file, vol, optional: true };
}

const STYLE: Record<string, Style> = {
  S: { font: 45, text: [255, 255, 255, 255], border: [255, 255, 255, 255], bg: [205, 35, 35, 255], sound: { id: 6, vol: 300 }, custom: ns('6veryvaluable.mp3', 300), icon: { size: 0, colour: 'Red', shape: 'Star' }, beam: { colour: 'Red', temp: false } },
  A: { font: 42, text: [25, 20, 10, 255], border: [25, 20, 10, 255], bg: [240, 140, 40, 255], sound: { id: 1, vol: 250 }, custom: ns('1maybevaluable.mp3', 300), icon: { size: 1, colour: 'Orange', shape: 'Diamond' }, beam: { colour: 'Orange', temp: false } },
  B: { font: 38, text: [25, 20, 10, 255], border: [25, 20, 10, 255], bg: [235, 205, 95, 255], sound: { id: 2, vol: 200 }, custom: ns('2currency.mp3', 250), icon: { size: 1, colour: 'Yellow', shape: 'Circle' }, beam: { colour: 'Yellow', temp: true } },
  C: { font: 35, text: [235, 205, 140, 255], border: [235, 205, 140, 255], bg: [35, 30, 25, 235], icon: { size: 2, colour: 'Yellow', shape: 'Kite' } },
  D: { font: 31, text: [200, 185, 145, 255], bg: [20, 18, 15, 210] },
  E: { font: 27, text: [150, 140, 120, 255], bg: [0, 0, 0, 180] },
  uniqueTop: { font: 45, text: [255, 255, 255, 255], border: [255, 140, 40, 255], bg: [175, 95, 30, 255], sound: { id: 3, vol: 300 }, custom: ns('6veryvaluable.mp3', 300), icon: { size: 0, colour: 'Brown', shape: 'Star' }, beam: { colour: 'Brown', temp: false } },
  unique: { font: 40, text: [190, 110, 45, 255], border: [190, 110, 45, 255], bg: [25, 15, 5, 240], sound: { id: 3, vol: 200 }, custom: ns('3uniques.mp3', 300), icon: { size: 1, colour: 'Brown', shape: 'Star' }, beam: { colour: 'Brown', temp: false } },
  wayTop: { font: 42, text: [255, 255, 255, 255], border: [255, 255, 255, 255], bg: [60, 40, 120, 255], sound: { id: 4, vol: 220 }, custom: ns('5highmaps.mp3', 300), icon: { size: 1, colour: 'White', shape: 'Square' }, beam: { colour: 'White', temp: true } },
  way: { font: 36, text: [210, 200, 255, 255], border: [210, 200, 255, 255], bg: [30, 20, 60, 230], custom: ns('4maps.mp3', 250), icon: { size: 2, colour: 'White', shape: 'Square' } },
  gem: { font: 36, text: [40, 220, 190, 255], border: [40, 220, 190, 255], bg: [10, 35, 35, 235], sound: { id: 5, vol: 150 }, icon: { size: 2, colour: 'Cyan', shape: 'Triangle' } },
  jewel: { font: 38, text: [130, 220, 255, 255], border: [130, 220, 255, 255], bg: [10, 25, 45, 240], icon: { size: 1, colour: 'Blue', shape: 'Hexagon' } },
  flask: { font: 32, text: [170, 230, 170, 255], bg: [15, 30, 15, 220] },
  rareJew: { font: 38, text: [255, 230, 110, 255], border: [255, 230, 110, 255], bg: [40, 30, 10, 240], icon: { size: 2, colour: 'Yellow', shape: 'Circle' } },
  rareTop: { font: 36, text: [255, 230, 110, 255], border: [200, 170, 80, 255], bg: [25, 20, 10, 230] },
  rare: { font: 32, text: [255, 230, 110, 255], bg: [0, 0, 0, 200] },
  magicTop: { font: 36, text: [140, 140, 255, 255], border: [140, 140, 255, 255], bg: [10, 10, 40, 230], icon: { size: 2, colour: 'Blue', shape: 'Circle' } },
  magic80: { font: 33, text: [140, 140, 255, 255], border: [90, 90, 180, 255], bg: [5, 5, 25, 220] },
  magic: { font: 30, text: [130, 130, 255, 255], bg: [0, 0, 0, 180] },
  normal: { font: 28, text: [200, 200, 200, 255], bg: [0, 0, 0, 160] },
  hidden: { font: 18, text: [130, 125, 115, 200], bg: [0, 0, 0, 120] },
};

const clone = (s: Style): Style => JSON.parse(JSON.stringify(s));

export function defaultRules(d: FilterData, strict: number): Rule[] {
  const rules: Rule[] = [];
  let n = 0;
  const add = (cat: string, title: string, show: boolean, conds: Cond[], style: Style, extra: Partial<Rule> = {}) =>
    rules.push({ id: `r${n++}`, cat, title, action: show ? 'Show' : 'Hide', conds, style: clone(show ? style : { ...STYLE.hidden }), ...extra });

  // 1. priced stackables by tier
  const byTier = new Map<string, string[]>(TIERS.map((t) => [t.key, []]));
  // poe.ninja lists leveled items as "Uncut Skill Gem (Level 20)"; the game BaseType has no level -> handled by level rules below
  for (const g of d.groups) for (const it of g.items) if (!LEVELED.test(it.en)) byTier.get(pinnedTier(it.en, it.chaos))!.push(it.en);
  for (const t of TIERS)
    add('Ценные предметы (по цене)', `Тир ${t.ru}`, strict < t.hideFrom, [{ key: 'BaseType', op: '==', vals: byTier.get(t.key)! }], STYLE[t.key], { tier: t.key });

  // currency without a price: before equipment rules (currency counts as Normal rarity in filters)
  add('Прочая валюта', 'Валюта и знамения без цены на poe.ninja', true, [{ key: 'Class', op: '==', vals: ['Stackable Currency', 'Omen'] }], STYLE.C);

  // 2. uniques
  // a filter cannot tell which unique dropped (only its base), so a base counts by its most expensive unique
  const ub = d.uniqueBases ?? [];
  const uTop = ub.filter((b) => b.max >= UNIQUE_TOP).map((b) => b.base);
  const uMid = ub.filter((b) => b.max >= UNIQUE_MIN && b.max < UNIQUE_TOP).map((b) => b.base);
  const uniq: Cond = { key: 'Rarity', vals: ['Unique'] };
  add('Уникальные', `Базы с уникальным от ${UNIQUE_TOP} хаосов`, true, [uniq, { key: 'BaseType', op: '==', vals: uTop }], STYLE.uniqueTop, { utier: 'top' });
  add('Уникальные', `Базы с уникальным от ${UNIQUE_MIN} хаосов`, true, [uniq, { key: 'BaseType', op: '==', vals: uMid }], STYLE.unique, { utier: 'mid' });
  add('Уникальные', `Остальные уникальные (дешевле ${UNIQUE_MIN} хаосов или без цены)`, strict < 2, [uniq], STYLE.unique, { utier: 'low' });

  // 3. waystones
  const way: Cond = { key: 'Class', op: '==', vals: ['Waystones'] };
  add('Путевые камни', 'Тир 15 и выше', true, [way, { key: 'WaystoneTier', op: '>=', vals: ['15'] }], STYLE.wayTop);
  add('Путевые камни', 'Тир 6–14', strict < 2, [way, { key: 'WaystoneTier', op: '>=', vals: ['6'] }], STYLE.way);
  add('Путевые камни', 'Тир 1–5', strict < 2, [way], STYLE.way);

  // 4. gems
  const uncut: Cond = { key: 'Class', op: '==', vals: ['Uncut Skill Gems', 'Uncut Support Gems', 'Uncut Spirit Gems'] };
  add('Камни', 'Неогранённые камни 19–20 уровня', true, [uncut, { key: 'ItemLevel', op: '>=', vals: ['19'] }], STYLE.A);
  add('Камни', 'Неогранённые камни 15–18 уровня', strict < 2, [uncut, { key: 'ItemLevel', op: '>=', vals: ['15'] }], STYLE.B);
  add('Камни', 'Неогранённые камни', true, [uncut], STYLE.gem);
  add('Камни', 'Камни умений и поддержки', strict < 4, [{ key: 'Class', op: '==', vals: ['Skill Gems', 'Support Gems'] }], STYLE.gem);

  // 5. jewels, relics, tablets
  add('Самоцветы, реликвии, плитки', 'Самоцветы', strict < 2, [{ key: 'Class', op: '==', vals: ['Jewels'] }], STYLE.jewel);
  add('Самоцветы, реликвии, плитки', 'Реликвии и плитки', strict < 4, [{ key: 'Class', op: '==', vals: ['Relics', 'Tablet'] }], STYLE.jewel);

  // 6. flasks and charms
  const flasks: Cond = { key: 'Class', op: '==', vals: ['Life Flasks', 'Mana Flasks', 'Charms'] };
  add('Флаконы и обереги', 'Качество 20% и выше', strict < 4, [flasks, { key: 'Quality', op: '>=', vals: ['20'] }], STYLE.flask);
  add('Флаконы и обереги', 'Кампания (уровень области до 65)', strict < 3, [flasks, { key: 'AreaLevel', op: '<', vals: ['65'] }], STYLE.flask);
  add('Флаконы и обереги', 'Остальные', strict < 2, [flasks], STYLE.flask);

  // 7. equipment by rarity (campaign first: area level below 65)
  const camp: Cond = { key: 'AreaLevel', op: '<', vals: ['65'] };
  add('Экипировка', 'Редкая бижутерия', true, [{ key: 'Rarity', vals: ['Rare'] }, { key: 'Class', op: '==', vals: ['Amulets', 'Rings', 'Belts'] }], STYLE.rareJew);
  add('Экипировка', 'Кампания: редкие', strict < 2, [camp, { key: 'Rarity', vals: ['Rare'] }], STYLE.rare);
  add('Экипировка', 'Редкие, уровень предмета 82+', strict < 5, [{ key: 'Rarity', vals: ['Rare'] }, { key: 'ItemLevel', op: '>=', vals: ['82'] }], STYLE.rareTop);
  add('Экипировка', 'Редкие', strict < 2, [{ key: 'Rarity', vals: ['Rare'] }], STYLE.rare);
  // magic bases of high item level (owner's request: 80 and 82)
  add('Экипировка', 'Магические, уровень предмета 82+', strict < 4, [{ key: 'Rarity', vals: ['Magic'] }, { key: 'ItemLevel', op: '>=', vals: ['82'] }], STYLE.magicTop);
  add('Экипировка', 'Магические, уровень предмета 80–81', strict < 4, [{ key: 'Rarity', vals: ['Magic'] }, { key: 'ItemLevel', op: '>=', vals: ['80'] }], STYLE.magic80);
  add('Экипировка', 'Кампания: магические', strict < 2, [camp, { key: 'Rarity', vals: ['Magic'] }], STYLE.magic);
  add('Экипировка', 'Магические', strict < 2, [{ key: 'Rarity', vals: ['Magic'] }], STYLE.magic);
  add('Экипировка', 'Кампания: обычные', strict < 2, [camp, { key: 'Rarity', vals: ['Normal'] }], STYLE.normal);
  add('Экипировка', 'Обычные', strict < 1, [{ key: 'Rarity', vals: ['Normal'] }], STYLE.normal);

  // 8. everything else
  add('Остальное', 'Всё остальное', strict < 2, [], STYLE.normal);
  return rules;
}
