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
}): Promise<{ data: FilterData; icons: string[] }> {
  const { cache, offline, bases, ruBases, itemClasses, ruItemClasses, iconOf } = opts;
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
  return {
    data: { built: new Date().toISOString(), league, source: 'https://poe.ninja/poe2/economy', rates, groups, classes, curChaos },
    icons: [...icons],
  };
}
