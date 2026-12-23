// "Useful for the build" weights. This is an opinion, not data from the game:
// the site says so next to the result. Edit freely; patterns are matched against internal stat ids.

export type Goal = 'survive' | 'damage' | 'farm' | 'sell';

export const GOALS: Record<Goal, string> = {
  survive: 'Выживаемость',
  damage: 'Урон',
  farm: 'Фарм',
  sell: 'Продажа',
};

/** [regexp on stat id, weight 0..1]. First match wins; unmatched stats weigh DEFAULT. */
export const WEIGHTS: Record<Goal, [RegExp, number][]> = {
  survive: [
    [/maximum_life|life_regeneration|life_recoup|life_leech/, 1],
    [/maximum_energy_shield|local_energy_shield/, 0.9],
    [/resistance|resist_all/, 0.8],
    [/physical_damage_reduction|armour|evasion|energy_shield_\+%/, 0.7],
    [/block|stun_threshold|ailment_threshold/, 0.6],
    [/maximum_mana|mana_regeneration/, 0.4],
    [/strength|dexterity|intelligence|attributes/, 0.3],
    [/accuracy|item_found|rarity|light_radius/, 0.1],
  ],
  damage: [
    [/damage|critical|attack_speed|cast_speed|gem_level|skill_level|penetrat/, 1],
    [/accuracy/, 0.7],
    [/strength|dexterity|intelligence|attributes/, 0.5],
    [/maximum_mana|mana_regeneration/, 0.4],
    [/maximum_life/, 0.3],
    [/resistance|armour|evasion|energy_shield/, 0.2],
    [/item_found|rarity/, 0.1],
  ],
  farm: [
    [/item_found_rarity|item_found_quantity|rarity/, 1],
    [/movement_speed/, 0.9],
    [/maximum_life|resistance/, 0.5],
    [/damage|attack_speed|cast_speed/, 0.5],
    [/armour|evasion|energy_shield/, 0.3],
    [/accuracy/, 0.2],
  ],
  sell: [
    [/maximum_life|movement_speed|gem_level|skill_level|resist_all/, 1],
    [/resistance|critical|attack_speed|cast_speed|maximum_energy_shield|local_energy_shield$/, 0.8],
    [/damage|item_found_rarity/, 0.7],
    [/armour|evasion|energy_shield_\+%/, 0.5],
    [/strength|dexterity|intelligence|attributes|maximum_mana/, 0.4],
    [/accuracy|light_radius/, 0.2],
  ],
};

export const DEFAULT_WEIGHT = 0.2;

export function weightOf(goal: Goal, stat: string): number {
  for (const [re, w] of WEIGHTS[goal]) if (re.test(stat)) return w;
  return DEFAULT_WEIGHT;
}
