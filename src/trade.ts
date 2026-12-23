// Build a link to the official trade site. No requests are made: the user opens the link.
import { FLAT, INC, type Defences } from './armour';

export type TradeHost = 'ru' | 'www';

export interface TradeStat {
  stat: string;
  value: number;
  ex?: string;
  de?: string;
}

export interface TradeInput {
  host: TradeHost;
  league: string;
  category?: string;
  stats: TradeStat[];
  defences: Defences;
  /** 0..1 multiplier for minimums (0.9 by default) */
  minFactor: number;
  quality?: number;
  runeSocket?: boolean;
}

/** stat id -> [pseudo id, multiplier]. Elemental resistances go into one total filter. */
export const PSEUDO: Record<string, [string, number]> = {
  base_maximum_life: ['pseudo.pseudo_total_life', 1],
  base_maximum_mana: ['pseudo.pseudo_total_mana', 1],
  'base_fire_damage_resistance_%': ['pseudo.pseudo_total_elemental_resistance', 1],
  'base_cold_damage_resistance_%': ['pseudo.pseudo_total_elemental_resistance', 1],
  'base_lightning_damage_resistance_%': ['pseudo.pseudo_total_elemental_resistance', 1],
  'base_resist_all_elements_%': ['pseudo.pseudo_total_elemental_resistance', 3],
  'fire_and_cold_damage_resistance_%': ['pseudo.pseudo_total_elemental_resistance', 2],
  'fire_and_lightning_damage_resistance_%': ['pseudo.pseudo_total_elemental_resistance', 2],
  'cold_and_lightning_damage_resistance_%': ['pseudo.pseudo_total_elemental_resistance', 2],
  'base_chaos_damage_resistance_%': ['pseudo.pseudo_total_chaos_resistance', 1],
  additional_strength: ['pseudo.pseudo_total_strength', 1],
  additional_dexterity: ['pseudo.pseudo_total_dexterity', 1],
  additional_intelligence: ['pseudo.pseudo_total_intelligence', 1],
};

const isLocalDefence = (s: string) => s in FLAT || s in INC;

export function buildQuery(i: TradeInput) {
  const pseudo = new Map<string, number>();
  const counts: object[] = [];
  const seen = new Set<string>();
  for (const s of i.stats) {
    if (isLocalDefence(s.stat)) continue; // covered by armour/evasion/ES minimums
    const p = PSEUDO[s.stat];
    if (p) {
      pseudo.set(p[0], (pseudo.get(p[0]) ?? 0) + s.value * p[1]);
      continue;
    }
    if (!s.ex && !s.de) continue;
    const key = s.ex ?? s.de!;
    if (seen.has(key)) continue;
    seen.add(key);
    const min = Math.floor(s.value * i.minFactor);
    const filters = [s.ex, s.de].filter(Boolean).map((id) => ({ id, value: { min } }));
    counts.push({ type: 'count', value: { min: 1 }, filters });
  }
  const stats: object[] = [];
  if (pseudo.size)
    stats.push({
      type: 'and',
      filters: [...pseudo].map(([id, v]) => ({ id, value: { min: Math.floor(v * i.minFactor) } })),
    });
  stats.push(...counts);

  const typeFilters: Record<string, unknown> = { rarity: { option: 'nonunique' } };
  if (i.category) typeFilters.category = { option: i.category };
  if (i.quality) typeFilters.quality = { min: i.quality };
  const eq: Record<string, unknown> = {};
  if (i.defences.ar) eq.ar = { min: Math.floor(i.defences.ar * i.minFactor) };
  if (i.defences.ev) eq.ev = { min: Math.floor(i.defences.ev * i.minFactor) };
  if (i.defences.es) eq.es = { min: Math.floor(i.defences.es * i.minFactor) };
  if (i.runeSocket) eq.rune_sockets = { min: 1 };

  const filters: Record<string, unknown> = { type_filters: { filters: typeFilters } };
  if (Object.keys(eq).length) filters.equipment_filters = { filters: eq };
  return { query: { status: { option: 'any' }, stats, filters }, sort: { price: 'asc' } };
}

export function tradeUrl(i: TradeInput): string {
  const q = buildQuery(i);
  return `https://${i.host}.pathofexile.com/trade2/search/poe2/${encodeURIComponent(i.league)}?q=${encodeURIComponent(JSON.stringify(q))}`;
}
