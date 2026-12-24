// Data for the loot filter page: priced stackable items (poe.ninja), Russian names and icons (repoe-fork),
// item classes used by filter rules. Written to public/data/filter-ru.json.
import fs from 'node:fs/promises';
import path from 'node:path';

const NINJA = 'https://poe.ninja/poe2/api';
/** poe.ninja exchange categories (checked to return data) -> our group key + Russian title */
export const NINJA_TYPES: [string, string][] = [
  ['Currency', 'Валюта'],
  ['Ritual', 'Знамения'],
  ['Essences', 'Эссенции'],
  ['Abyss', 'Бездна'],
  ['Runes', 'Руны'],
  ['SoulCores', 'Ядра душ'],
  ['Fragments', 'Фрагменты'],
  ['Breach', 'Разлом'],
  ['Delirium', 'Делириум'],
  ['Expedition', 'Экспедиция'],
  ['Idols', 'Идолы'],
  ['UncutGems', 'Неогранённые камни'],
  ['LineageSupportGems', 'Камни поддержки рода'],
];

export interface FilterItem {
  /** English name = BaseType in the filter file */
  en: string;
  ru: string;
  /** filter Class value (English) */
  cls?: string;
  ic?: string;
  /** price in chaos orbs (poe.ninja), absent when not priced */
  chaos?: number;
}

export interface UniqueBase {
  /** English base type = BaseType in the filter */
  base: string;
  baseRu: string;
  ic?: string;
  /** most expensive unique on this base (chaos) */
  max: number;
  uniques: { en: string; ru: string; chaos: number; qty: number; ic?: string }[];
}

export interface FilterData {
  built: string;
  league: string;
  source: string;
  /** how many chaos / exalted equal one divine */
  rates: { chaos: number; exalted: number };
  groups: { key: string; ru: string; items: FilterItem[] }[];
  /** filter Class names (English) -> Russian */
  classes: Record<string, string>;
  /** currency id (as in poe2-ru.json "cur") -> chaos */
  curChaos: Record<string, number>;
  /** unique prices grouped by base (poe2scout) */
  uniqueBases: UniqueBase[];
  uniqueSource: string;
}

async function getJson(url: string, cacheFile: string, offline: boolean): Promise<any> {
  if (offline) return JSON.parse(await fs.readFile(cacheFile, 'utf8'));
  const r = await fetch(url, { headers: { 'User-Agent': 'poe2-tier static site build (GitHub Actions, once a day)' } });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  const t = await r.text();
  await fs.mkdir(path.dirname(cacheFile), { recursive: true });
  await fs.writeFile(cacheFile, t);
  return JSON.parse(t);
}

export async function buildFilterData(opts: {
  cache: string;
  offline: boolean;
  bases: Record<string, any>;
  ruBases: Record<string, any>;
  itemClasses: Record<string, any>;
  ruItemClasses: Record<string, any>;
  iconOf: (b: any) => { ic?: string };
  uniques: Record<string, any>;
  ruUniques: Record<string, any>;
}): Promise<{ data: FilterData; icons: string[] }> {
  const { cache, offline, bases, ruBases, itemClasses, ruItemClasses, iconOf, uniques, ruUniques } = opts;
  const state = await getJson(`${NINJA}/data/index-state`, path.join(cache, 'ninja', 'index-state.json'), offline);
  const league: string = (state.economyLeagues as any[]).find((l) => l.indexed && !l.hardcore)?.name ?? 'Standard';

  // English name -> released base item (first with a Russian name wins)
  const byName = new Map<string, [string, any]>();
  for (const [id, b] of Object.entries(bases)) {
    if (b.release_state !== 'released' || !ruBases[id]?.name) continue;
    if (!byName.has(b.name)) byName.set(b.name, [id, b]);
  }
  const clsName = (k: string) => itemClasses[k]?.name as string | undefined;

  let rates = { chaos: 0, exalted: 0 };
  const groups: FilterData['groups'] = [];
  const icons = new Set<string>();
  const curChaos: Record<string, number> = {};
  const seen = new Set<string>();
  for (const [type, ru] of NINJA_TYPES) {
    const file = path.join(cache, 'ninja', `${type}.json`);
    const url = `${NINJA}/economy/exchange/current/overview?league=${encodeURIComponent(league)}&type=${type}`;
    let j: any;
    try {
      j = await getJson(url, file, offline);
    } catch (e) {
      console.warn(`poe.ninja ${type}: ${(e as Error).message}`);
      continue;
    }
    if (j.core?.rates?.chaos && !rates.chaos) rates = { chaos: j.core.rates.chaos, exalted: j.core.rates.exalted };
    const names = new Map<string, string>((j.items ?? []).map((x: any) => [x.id, x.name]));
    const items: FilterItem[] = [];
    for (const l of j.lines ?? []) {
      const en = names.get(l.id);
      if (!en || seen.has(en)) continue;
      seen.add(en);
      const hit = byName.get(en);
      const chaos = typeof l.primaryValue === 'number' ? +(l.primaryValue * (j.core?.rates?.chaos ?? 0)).toFixed(3) : undefined;
      const it: FilterItem = { en, ru: hit ? ruBases[hit[0]].name : en, ...(chaos !== undefined ? { chaos } : {}) };
      if (hit) {
        const c = clsName(hit[1].item_class);
        if (c) it.cls = c;
        const ic = iconOf(hit[1]).ic;
        if (ic) {
          it.ic = ic;
          icons.add(ic);
        }
        if (hit[0].startsWith('Metadata/Items/Currency/') && chaos !== undefined) curChaos[hit[0].slice('Metadata/Items/Currency/'.length)] = chaos;
      }
      items.push(it);
    }
    items.sort((a, b) => (b.chaos ?? -1) - (a.chaos ?? -1));
    if (items.length) groups.push({ key: type, ru, items });
  }

  // classes used by the default rules (English filter value -> Russian)
  const classes: Record<string, string> = {};
  for (const [k, c] of Object.entries(itemClasses)) {
    if (c?.name && ruItemClasses[k]?.name) classes[c.name] = ruItemClasses[k].name;
  }
  const uniqueBases = await fetchUniques({ cache, offline, league, byName, ruBases, uniques, ruUniques, iconOf, icons });
  return {
    data: {
      built: new Date().toISOString(), league, source: 'https://poe.ninja/poe2/economy', rates, groups, classes, curChaos,
      uniqueBases, uniqueSource: 'https://poe2scout.com',
    },
    icons: [...icons],
  };
}

// ---------------------------------------------------------------- unique prices (poe2scout public API, MIT)
const SCOUT = 'https://api.poe2scout.com/poe2';
const SCOUT_CATEGORIES = ['accessory', 'armour', 'flask', 'jewel', 'map', 'weapon', 'sanctum'];
const UA = 'poe2-tier static site build, once a day (https://github.com/cosmodesant49/Abys_craft_poe2)';

async function fetchUniques(o: {
  cache: string; offline: boolean; league: string; byName: Map<string, [string, any]>; ruBases: Record<string, any>;
  uniques: Record<string, any>; ruUniques: Record<string, any>; iconOf: (b: any) => { ic?: string }; icons: Set<string>;
}): Promise<UniqueBase[]> {
  // repoe unique id by English name -> Russian name, icon
  const uniqByName = new Map<string, [string, any]>();
  for (const [id, u] of Object.entries(o.uniques)) if (!uniqByName.has(u.name)) uniqByName.set(u.name, [id, u]);
  const bases = new Map<string, UniqueBase>();
  for (const cat of SCOUT_CATEGORIES) {
    for (let page = 1; page <= 10; page++) {
      const url = `${SCOUT}/Leagues/${encodeURIComponent(o.league)}/Uniques/ByCategory?category=${cat}&perPage=250&page=${page}&referenceCurrency=chaos`;
      const file = path.join(o.cache, 'scout', `${cat}-${page}.json`);
      let j: any;
      try {
        j = o.offline ? JSON.parse(await fs.readFile(file, 'utf8')) : await scoutGet(url, file);
      } catch (e) {
        console.warn(`poe2scout ${cat}: ${(e as Error).message}`);
        break;
      }
      for (const it of j.Items ?? []) {
        if (typeof it.CurrentPrice !== 'number' || !it.Type || !it.Name) continue;
        if (/^[A-Z0-9_ ]+$/.test(it.Name)) continue; // placeholder entries such as "INCOMPLETE"
        const hit = o.byName.get(it.Type);
        let b = bases.get(it.Type);
        if (!b) {
          const ic = hit ? o.iconOf(hit[1]).ic : undefined;
          if (ic) o.icons.add(ic);
          b = { base: it.Type, baseRu: hit ? o.ruBases[hit[0]].name : it.Type, ...(ic ? { ic } : {}), max: 0, uniques: [] };
          bases.set(it.Type, b);
        }
        const u = uniqByName.get(it.Name);
        const uic = u ? o.iconOf(u[1]).ic : undefined;
        if (uic) o.icons.add(uic);
        b.uniques.push({ en: it.Name, ru: (u && o.ruUniques[u[0]]?.name) || it.Name, chaos: +it.CurrentPrice.toFixed(2), qty: it.CurrentQuantity ?? 0, ...(uic ? { ic: uic } : {}) });
        b.max = Math.max(b.max, +it.CurrentPrice.toFixed(2));
      }
      if (!j.Pages || page >= j.Pages) break;
    }
  }
  for (const b of bases.values()) b.uniques.sort((a, c) => c.chaos - a.chaos);
  return [...bases.values()].sort((a, b) => b.max - a.max);
}

async function scoutGet(url: string, file: string): Promise<any> {
  const r = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  const t = await r.text();
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, t);
  return JSON.parse(t);
}
