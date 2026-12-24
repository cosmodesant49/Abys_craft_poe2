// Downloads source data, keeps only what the site needs and writes public/data/poe2-ru.json.
// Usage: tsx scripts/build-data.ts [--offline]   (--offline reads .cache/ instead of downloading)
import fs from 'node:fs/promises';
import path from 'node:path';
import { normalizeTemplate } from '../src/text';
import type { DataFile, ModRow, BaseRow, RuneRow, StatEntry } from '../src/types';
import { buildFilterData } from './filter-data';

const REPOE = 'https://raw.githubusercontent.com/repoe-fork/poe2/master/data';
const EE2 = 'https://raw.githubusercontent.com/Kvan7/Exiled-Exchange-2/master/renderer/public/data/ru';
const SOURCES = {
  mods: `${REPOE}/mods.json`,
  base_items: `${REPOE}/base_items.json`,
  ru_base_items: `${REPOE}/Russian/base_items.json`,
  augments: `${REPOE}/augments.json`,
  ru_item_classes: `${REPOE}/Russian/item_classes.json`,
  item_classes: `${REPOE}/item_classes.json`,
  uniques: `${REPOE}/uniques.json`,
  ru_uniques: `${REPOE}/Russian/uniques.json`,
  stats: `${EE2}/stats.ndjson`,
  tree: 'https://api.github.com/repos/repoe-fork/poe2/git/trees/master?recursive=1',
};
const ICONS = 'https://raw.githubusercontent.com/repoe-fork/poe2/master/data/Art/2DItems';
const ICON_DIR = path.resolve('public/icons');
const FILES: Record<keyof typeof SOURCES, string> = {
  mods: 'mods.json',
  base_items: 'base_items.json',
  ru_base_items: 'ru_base_items.json',
  augments: 'augments.json',
  ru_item_classes: 'ru_item_classes.json',
  item_classes: 'item_classes.json',
  uniques: 'uniques.json',
  ru_uniques: 'ru_uniques.json',
  stats: 'stats.ndjson',
  tree: 'tree.json',
};
const CACHE = path.resolve('.cache');
const OUT = path.resolve('public/data/poe2-ru.json');
const offline = process.argv.includes('--offline');

async function get(name: keyof typeof SOURCES): Promise<string> {
  const file = path.join(CACHE, FILES[name]);
  if (!offline) {
    // GitHub API: use the Actions token when present (avoids the anonymous rate limit); never stored in the repo
    const auth = SOURCES[name].startsWith('https://api.github.com/') && process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : undefined;
    const r = await fetch(SOURCES[name], { headers: auth });
    if (!r.ok) throw new Error(`${SOURCES[name]}: HTTP ${r.status}`);
    const t = await r.text();
    await fs.mkdir(CACHE, { recursive: true });
    await fs.writeFile(file, t);
    return t;
  }
  return fs.readFile(file, 'utf8');
}

// Item classes we support -> trade category (from Exiled-Exchange-2 CATEGORY_TO_TRADE_ID, MIT).
const TRADE_CATEGORY: Record<string, string> = {
  Helmet: 'armour.helmet', 'Body Armour': 'armour.chest', Gloves: 'armour.gloves', Boots: 'armour.boots',
  TowerShield: 'armour.towershield', Targe: 'armour.targe', CrestShield: 'armour.crestshield', Buckler: 'armour.buckler',
  Focus: 'armour.focus', Quiver: 'armour.quiver',
  Amulet: 'accessory.amulet', Ring: 'accessory.ring', Belt: 'accessory.belt',
  'One Hand Sword': 'weapon.onesword', 'Two Hand Sword': 'weapon.twosword', 'One Hand Axe': 'weapon.oneaxe',
  'Two Hand Axe': 'weapon.twoaxe', 'One Hand Mace': 'weapon.onemace', 'Two Hand Mace': 'weapon.twomace',
  Bow: 'weapon.bow', Crossbow: 'weapon.crossbow', Wand: 'weapon.wand', Staff: 'weapon.staff', Warstaff: 'weapon.warstaff',
  Sceptre: 'weapon.sceptre', Spear: 'weapon.spear', Flail: 'weapon.flail', Claw: 'weapon.claw', Dagger: 'weapon.dagger',
  Talisman: 'weapon.talisman',
};

async function main() {
  const [modsT, basesT, ruBasesT, augT, ruClsT, statsT, treeT, clsT, uniqT, ruUniqT] = await Promise.all(
    (['mods', 'base_items', 'ru_base_items', 'augments', 'ru_item_classes', 'stats', 'tree', 'item_classes', 'uniques', 'ru_uniques'] as const).map(get),
  );
  // item icons available as webp in repoe-fork (game art, © Grinding Gear Games)
  const iconFiles = new Set<string>(
    (JSON.parse(treeT).tree as { path: string }[])
      .map((x) => x.path)
      .filter((p) => p.startsWith('data/Art/2DItems/') && p.endsWith('.webp'))
      .map((p) => p.slice('data/Art/2DItems/'.length, -'.webp'.length)),
  );
  const ruClasses = JSON.parse(ruClsT) as Record<string, any>;
  const classes: DataFile['classes'] = {};
  for (const [cls, cat] of Object.entries(TRADE_CATEGORY)) {
    const raw: string = ruClasses[cls]?.category ?? '';
    classes[cls] = { ru: raw.replace(/\[[^|\]]*\|([^\]]*)\]/g, '$1').replace(/[\[\]]/g, ''), trade: cat };
  }
  const mods = JSON.parse(modsT) as Record<string, any>;
  const bases = JSON.parse(basesT) as Record<string, any>;
  const ruBases = JSON.parse(ruBasesT) as Record<string, any>;
  const augments = JSON.parse(augT) as Record<string, any>;

  // ---- bases
  const baseRows: BaseRow[] = [];
  const baseTags = new Set<string>();
  for (const [id, b] of Object.entries(bases)) {
    if (b.domain !== 'item' || b.release_state !== 'released' || !TRADE_CATEGORY[b.item_class]) continue;
    const ru = ruBases[id]?.name;
    if (!ru) continue;
    const p = b.properties ?? {};
    const req = b.requirements ?? {};
    baseRows.push({
      id,
      en: b.name,
      ru,
      cls: b.item_class,
      tags: b.tags,
      ar: p.armour?.max ?? 0,
      ev: p.evasion?.max ?? 0,
      es: p.energy_shield?.max ?? 0,
      req: [req.level ?? 0, req.strength ?? 0, req.dexterity ?? 0, req.intelligence ?? 0],
      drop: b.drop_level ?? 0,
      ...iconOf(b, iconFiles),
    });
    for (const t of b.tags) baseTags.add(t);
  }

  // ---- modifiers: regular item affixes + desecrated (abyss) affixes that can appear on equipment
  const modRows: ModRow[] = [];
  for (const [id, m] of Object.entries(mods)) {
    if (m.domain !== 'item' && m.domain !== 'desecrated') continue;
    if (m.generation_type !== 'prefix' && m.generation_type !== 'suffix') continue;
    const sw = (m.spawn_weights as { tag: string; weight: number }[]).filter((w) => baseTags.has(w.tag) || w.tag.endsWith('_mod'));
    if (!sw.some((w) => w.weight > 0)) continue;
    if (!m.stats?.length) continue;
    modRows.push({
      id,
      t: m.generation_type === 'prefix' ? 'p' : 's',
      d: m.domain === 'desecrated' ? 1 : 0,
      g: m.groups,
      lvl: m.required_level ?? 1,
      st: m.stats.map((s: any) => [s.id, s.min, s.max] as [string, number, number]),
      sw: sw.map((w) => [w.tag, w.weight] as [string, number]),
      ...(m.is_essence_only ? { ess: 1 } : {}),
      ...(m.implicit_tags?.length ? { tg: m.implicit_tags as string[] } : {}),
    });
  }

  // ---- runes that raise local armour/evasion/energy shield (Iron runes)
  const runes: RuneRow[] = [];
  for (const [id, a] of Object.entries(augments)) {
    const arm = a.categories?.Armour;
    if (!arm) continue;
    const i = ((arm.stats ?? []) as any[]).findIndex((s) => s.id === 'local_armour_and_evasion_and_energy_shield_+%');
    if (i < 0) continue;
    const m = /(\d+)%/.exec(arm.stat_text[i]);
    if (!m) continue;
    runes.push({ id, ru: ruBases[id]?.name ?? bases[id]?.name ?? id, lvl: a.required_level ?? 0, pct: +m[1] });
  }
  runes.sort((a, b) => a.pct - b.pct);

  // ---- Russian names of crafting currency, omens and bones (for the craft page)
  const cur: Record<string, string> = {};
  const curIc: Record<string, string> = {};
  for (const [id, b] of Object.entries(bases)) {
    if (!/^Metadata\/Items\/Currency\/(Currency(UpgradeToMagic|AddModToMagic|UpgradeMagicToRare|UpgradeToRare|AddModToRare|RerollRare|RemoveMod|ModValues|FractureRare|CorruptedEssence|LesserEssence|GreaterEssence|PerfectEssence|Essence)\d?|Omen|AbyssalBenchTicket)/.test(id)) continue;
    if (b.release_state !== 'released') continue;
    const ru = ruBases[id]?.name;
    if (!ru) continue;
    const key = id.replace('Metadata/Items/Currency/', '');
    cur[key] = ru;
    const ic = iconOf(b, iconFiles).ic;
    if (ic) curIc[key] = ic;
  }

  // ---- russian text -> internal stat id -> trade ids
  const stats: Record<string, StatEntry[]> = {};
  const usedStatIds = new Set(modRows.flatMap((m) => m.st.map((s) => s[0])));
  const tx: Record<string, string> = {};
  const txNeg: Record<string, string> = {};
  const perMinute: string[] = [];
  const add = (s: any) => {
    if (!s.id || !s.matchers) return;
    if (usedStatIds.has(s.id) && !tx[s.id]) {
      const m = s.matchers.find((x: any) => typeof x.string === 'string' && !x.negate) ?? s.matchers.find((x: any) => typeof x.string === 'string');
      if (m) tx[s.id] = m.string.trim();
      const n = s.matchers.find((x: any) => typeof x.string === 'string' && x.negate);
      if (n) txNeg[s.id] = n.string.trim();
      if (s.dp) perMinute.push(s.id);
    }
    const ids = s.trade?.ids ?? {};
    for (const mt of s.matchers) {
      if (typeof mt.string !== 'string') continue;
      const key = normalizeTemplate(mt.string);
      const e: StatEntry = { s: s.id };
      if (ids.explicit?.[0]) e.ex = ids.explicit[0];
      if (ids.desecrated?.[0]) e.de = ids.desecrated[0];
      if (mt.negate) e.neg = 1;
      if (!usedStatIds.has(s.id) && !e.ex) continue;
      (stats[key] ??= []).push(e);
    }
  };
  for (const line of statsT.split('\n')) {
    if (!line.trim()) continue;
    const o = JSON.parse(line);
    if (o.stats) o.stats.forEach(add);
    else add(o);
  }

  const out: DataFile = {
    built: new Date().toISOString(),
    sources: SOURCES,
    classes,
    bases: baseRows,
    mods: modRows,
    runes,
    stats,
    tx,
    txNeg,
    perMinute,
    cur,
    curIc,
  };
  // ---- loot filter page data (prices from poe.ninja)
  const filter = await buildFilterData({
    cache: CACHE,
    offline,
    bases,
    ruBases,
    itemClasses: JSON.parse(clsT),
    ruItemClasses: ruClasses,
    iconOf: (b) => iconOf(b, iconFiles),
    uniques: JSON.parse(uniqT),
    ruUniques: JSON.parse(ruUniqT),
  });
  await fs.writeFile(path.resolve('public/data/filter-ru.json'), JSON.stringify(filter.data));
  console.log(`filter: uniques=${filter.data.uniqueBases.reduce((a, b) => a + b.uniques.length, 0)} on ${filter.data.uniqueBases.length} bases, league=${filter.data.league} groups=${filter.data.groups.map((g) => `${g.key}:${g.items.length}`).join(' ')} 1div=${filter.data.rates.chaos}c`);

  await downloadSounds();
  await downloadIcons(new Set([...baseRows.map((b) => b.ic).filter((x): x is string => !!x), ...Object.values(curIc), ...filter.icons]));
  await fs.mkdir(path.dirname(OUT), { recursive: true });
  const json = JSON.stringify(out);
  await fs.writeFile(OUT, json);
  console.log(`bases=${baseRows.length} mods=${modRows.length} runes=${runes.length} stat templates=${Object.keys(stats).length} size=${(json.length / 1024).toFixed(0)}KB`);
}

// NeverSink's PoE2 filter custom sounds (MIT): served by the site for preview and the "filter + sounds" zip
const NS_RAW = 'https://raw.githubusercontent.com/NeverSinkDev/NeverSink-Filter-for-PoE2/main';
const NS_SOUND_FILES = ['6veryvaluable.mp3', '1maybevaluable.mp3', '2currency.mp3', '3uniques.mp3', '4maps.mp3', '5highmaps.mp3', '7chancing.mp3', '12leveling.mp3'];
async function downloadSounds() {
  const outDir = path.resolve('public/sounds');
  await fs.mkdir(outDir, { recursive: true });
  const items: [string, string][] = [
    ...NS_SOUND_FILES.map((f) => [f, `${NS_RAW}/${encodeURIComponent('(STYLE) CUSTOMSOUNDS')}/${f}`] as [string, string]),
    ['LICENSE-NeverSink.txt', `${NS_RAW}/LICENSE`],
  ];
  for (const [name, url] of items) {
    const cache = path.join(CACHE, 'sounds', name);
    let buf: Buffer;
    try {
      buf = await fs.readFile(cache);
    } catch {
      if (offline) throw new Error(`sound ${name} is not cached`);
      const r = await fetch(url);
      if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
      buf = Buffer.from(await r.arrayBuffer());
      await fs.mkdir(path.dirname(cache), { recursive: true });
      await fs.writeFile(cache, buf);
    }
    await fs.writeFile(path.join(outDir, name), buf);
  }
  console.log(`sounds: ${NS_SOUND_FILES.length} + licence`);
}

function iconOf(b: any, files: Set<string>): { ic?: string } {
  const dds: string | undefined = b.visual_identity?.dds_file;
  const p = dds?.replace(/^Art\/2DItems\//, '').replace(/\.dds$/, '');
  return p && files.has(p) ? { ic: p } : {};
}

/** Copy icons into public/icons (served by the site itself); cached in .cache/icons. */
async function downloadIcons(paths: Set<string>) {
  const list = [...paths];
  let fetched = 0;
  const worker = async () => {
    for (let p = list.pop(); p; p = list.pop()) {
      const cache = path.join(CACHE, 'icons', p + '.webp');
      const out = path.join(ICON_DIR, p + '.webp');
      let buf: Buffer | null = null;
      try {
        buf = await fs.readFile(cache);
      } catch {
        if (offline) continue;
        const r = await fetch(`${ICONS}/${p}.webp`);
        if (!r.ok) throw new Error(`icon ${p}: HTTP ${r.status}`);
        buf = Buffer.from(await r.arrayBuffer());
        await fs.mkdir(path.dirname(cache), { recursive: true });
        await fs.writeFile(cache, buf);
        fetched++;
      }
      await fs.mkdir(path.dirname(out), { recursive: true });
      await fs.writeFile(out, buf);
    }
  };
  await Promise.all(Array.from({ length: 12 }, worker));
  console.log(`icons: ${paths.size} (downloaded ${fetched})`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
