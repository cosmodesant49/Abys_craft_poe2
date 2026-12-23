// Local defences: armour (ar), evasion (ev), energy shield (es).
export type Def = 'ar' | 'ev' | 'es';
export const DEFS: Def[] = ['ar', 'ev', 'es'];
export type Defences = Record<Def, number>;
export const zero = (): Defences => ({ ar: 0, ev: 0, es: 0 });

/** Flat local stats. */
export const FLAT: Record<string, Def> = {
  local_base_physical_damage_reduction_rating: 'ar',
  local_base_evasion_rating: 'ev',
  local_energy_shield: 'es',
};

/** Local "% increased" stats and the defences they touch. */
export const INC: Record<string, Def[]> = {
  'local_physical_damage_reduction_rating_+%': ['ar'],
  'local_evasion_rating_+%': ['ev'],
  'local_energy_shield_+%': ['es'],
  'local_armour_and_evasion_+%': ['ar', 'ev'],
  'local_armour_and_energy_shield_+%': ['ar', 'es'],
  'local_evasion_and_energy_shield_+%': ['ev', 'es'],
  'local_armour_and_evasion_and_energy_shield_+%': ['ar', 'ev', 'es'],
};

export interface StatValue {
  stat: string;
  value: number;
}

export function sumLocal(stats: StatValue[]): { flat: Defences; inc: Defences } {
  const flat = zero(), inc = zero();
  for (const { stat, value } of stats) {
    if (FLAT[stat]) flat[FLAT[stat]] += value;
    for (const d of INC[stat] ?? []) inc[d] += value;
  }
  return { flat, inc };
}

/** итог = (база + плоская) * (1 + (увеличение% + вариант% + руна%) / 100) * (1 + качество / 100) */
export function defenceValue(base: number, flat: number, incPct: number, quality: number): number {
  if (!base && !flat) return 0;
  return Math.round((base + flat) * (1 + incPct / 100) * (1 + quality / 100));
}

/** Base value from what the tooltip shows: база = показано / ((1+inc)(1+q)) - плоская */
export function baseFromShown(shown: number, flat: number, incPct: number, quality: number): number {
  return shown / ((1 + incPct / 100) * (1 + quality / 100)) - flat;
}

export interface DefenceInput {
  base: Defences;
  flat: Defences;
  inc: Defences;
  /** extra % from the variant being considered */
  variantFlat?: Defences;
  variantInc?: Defences;
  /** rune % increased armour/evasion/ES. If the item already has a rune, pass 0 (it is in `inc`). */
  runePct: number;
  quality: number;
}

export function defences(i: DefenceInput): Defences {
  const out = zero();
  for (const d of DEFS) {
    out[d] = defenceValue(
      i.base[d],
      i.flat[d] + (i.variantFlat?.[d] ?? 0),
      i.inc[d] + (i.variantInc?.[d] ?? 0) + (i.base[d] ? i.runePct : 0),
      i.quality,
    );
  }
  return out;
}
