// Small own SVG glyphs by modifier type (the game has no modifier icons).
// Type comes from the mod's implicit tags (game data); untagged mods fall back to stat id keywords.
import type { ModRow } from '../types';

interface Glyph {
  title: string;
  color: string;
  /** SVG content for viewBox 0 0 16 16 */
  body: string;
}

const G: Record<string, Glyph> = {
  fire: { title: 'огонь', color: '#ea7a3c', body: '<path d="M8 1c1 3 4 4.5 4 8.3A4 4 0 0 1 4 9.3C4 7.5 5 6.4 6 5.6c0 1.6.6 2.4 1.4 2.8C7 6 7.3 3.5 8 1z"/>' },
  cold: { title: 'холод', color: '#78bdf0', body: '<g stroke="currentColor" stroke-width="1.5" stroke-linecap="round" fill="none"><path d="M8 1.5v13M2.4 4.75l11.2 6.5M2.4 11.25l11.2-6.5M6.2 2.6 8 4l1.8-1.4M6.2 13.4 8 12l1.8 1.4"/></g>' },
  lightning: { title: 'молния', color: '#f2d64b', body: '<path d="M9.5 1 3.5 9h3.8L6 15l6.5-8.4H8.6z"/>' },
  chaos: { title: 'хаос', color: '#c06ae0', body: '<path d="M8 1.5 14.5 8 8 14.5 1.5 8zm0 3L4.5 8 8 11.5 11.5 8z"/><circle cx="8" cy="8" r="1.4"/>' },
  physical: { title: 'физический урон', color: '#cfc7b8', body: '<path d="M12.8 1.5h1.7v1.7L7.3 10.4l1.2 1.2-1 1-1.4-1.4-2.6 2.6-1-1 2.6-2.6L3.7 8.8l1-1 1.2 1.2z"/>' },
  life: { title: 'здоровье', color: '#e0524d', body: '<path d="M8 14.2S1.5 10.2 1.5 5.6A3.3 3.3 0 0 1 8 4a3.3 3.3 0 0 1 6.5 1.6c0 4.6-6.5 8.6-6.5 8.6z"/>' },
  mana: { title: 'мана', color: '#4f86ea', body: '<path d="M8 1.2s4.8 5.3 4.8 8.6a4.8 4.8 0 0 1-9.6 0C3.2 6.5 8 1.2 8 1.2z"/>' },
  es: { title: 'энергощит', color: '#83d6ea', body: '<path d="M8 1 14 4.5v7L8 15l-6-3.5v-7zm0 2.3L4 5.6v4.8l4 2.3 4-2.3V5.6z"/>' },
  armour: { title: 'броня', color: '#c4a978', body: '<path d="M8 1 14 3v4.6c0 3.6-2.6 6.2-6 7.4-3.4-1.2-6-3.8-6-7.4V3z"/>' },
  evasion: { title: 'уклонение', color: '#8fd07c', body: '<path d="M2 12.5C4 6 8.5 2.5 14 2c-.5 5.5-4 10-10.5 12l-.7-.7 5.7-6.6-6.6 5.7z"/>' },
  defences: { title: 'защита', color: '#b9b09c', body: '<path d="M8 1 14 3v4.6c0 3.6-2.6 6.2-6 7.4-3.4-1.2-6-3.8-6-7.4V3zm0 2v10c2.4-1 4-3 4-5.4V4.3z"/>' },
  resistance: { title: 'сопротивление стихиям', color: '#e6dfd3', body: '<path fill="#ea7a3c" d="M8 8V1.5A6.5 6.5 0 0 1 13.6 11.2z"/><path fill="#78bdf0" d="M8 8l5.6 3.2A6.5 6.5 0 0 1 2.4 11.2z"/><path fill="#f2d64b" d="M8 8 2.4 11.2A6.5 6.5 0 0 1 8 1.5z"/>' },
  critical: { title: 'критический удар', color: '#f3c24f', body: '<path d="M8 1l1.6 5.4L15 8l-5.4 1.6L8 15l-1.6-5.4L1 8l5.4-1.6z"/>' },
  speed: { title: 'скорость', color: '#9fd8c0', body: '<path d="M2 3h3l5 5-5 5H2l5-5zm6 0h3l5 5-5 5H8l5-5z"/>' },
  attribute: { title: 'характеристики', color: '#d8b26a', body: '<circle cx="8" cy="3.6" r="2.4"/><circle cx="3.6" cy="11.6" r="2.4"/><circle cx="12.4" cy="11.6" r="2.4"/>' },
  minion: { title: 'приспешники', color: '#a9b4b8', body: '<path d="M8 1.5a5 5 0 0 1 5 5v6.8l-1.7-1.3-1.6 1.3L8 12l-1.7 1.3L4.7 12 3 13.3V6.5a5 5 0 0 1 5-5zM6 5.5a1 1 0 1 0 0 2 1 1 0 0 0 0-2zm4 0a1 1 0 1 0 0 2 1 1 0 0 0 0-2z"/>' },
  gem: { title: 'уровень камней', color: '#5fcfa4', body: '<path d="M4.5 2h7L15 6l-7 8.5L1 6zm.6 4L8 11.6 10.9 6z"/>' },
  caster: { title: 'чары', color: '#a990f2', body: '<path d="M2 13.3 9.6 5.7l.7.7-7.6 7.6zM11 1l.8 2.2L14 4l-2.2.8L11 7l-.8-2.2L8 4l2.2-.8zM13.5 8l.4 1.1 1.1.4-1.1.4-.4 1.1-.4-1.1-1.1-.4 1.1-.4z"/>' },
  attack: { title: 'атака', color: '#d68f5c', body: '<path d="M2 1.5h2.5l6 6 1.2-1.2 1 1-1.5 1.5 2.5 2.5V13l-1.2 1.2h-1.7l-2.5-2.5-1.5 1.5-1-1 1.2-1.2-6-6z"/>' },
  block: { title: 'блок', color: '#bfae8a', body: '<path d="M2 2h12v5c0 4-3 6.5-6 7.5C5 13.5 2 11 2 7zm2 3v2h8V5z"/>' },
  ailment: { title: 'состояния', color: '#7fc957', body: '<circle cx="6" cy="9.5" r="4"/><circle cx="11.5" cy="5" r="2.6"/><circle cx="12.5" cy="11.5" r="1.6"/>' },
  rarity: { title: 'находки', color: '#e6c55a', body: '<circle cx="8" cy="8" r="6.3"/><path fill="#1b1916" d="M8 4.2 9 7h2.8l-2.3 1.7.9 2.8L8 9.8l-2.4 1.7.9-2.8L4.2 7H7z"/>' },
  flask: { title: 'флаконы и талисманы', color: '#c9a35f', body: '<path d="M6 1.5h4v1.3h-.7v3.1C11.6 6.9 13 8.6 13 10.6c0 2.6-2.2 3.9-5 3.9s-5-1.3-5-3.9c0-2 1.4-3.7 3.7-4.7V2.8H6z"/>' },
  other: { title: 'прочее', color: '#9c9385', body: '<circle cx="8" cy="8" r="3.2"/>' },
};

// order matters: the first matching tag wins
const BY_TAG: [string, string][] = [
  ['fire', 'fire'], ['cold', 'cold'], ['lightning', 'lightning'], ['chaos', 'chaos'],
  ['elemental_resistance', 'resistance'],
  ['minion', 'minion'], ['gem', 'gem'],
  ['life', 'life'], ['flat_life_regen', 'life'], ['mana', 'mana'],
  ['energy_shield', 'es'], ['armour', 'armour'], ['evasion', 'evasion'], ['block', 'block'],
  ['critical', 'critical'], ['caster_critical', 'critical'],
  ['speed', 'speed'], ['caster_speed', 'speed'],
  ['attribute', 'attribute'],
  ['physical', 'physical'], ['physical_damage', 'physical'], ['bleed', 'physical'],
  ['ailment', 'ailment'], ['poison', 'ailment'], ['curse', 'ailment'],
  ['drop', 'rarity'], ['flask', 'flask'], ['charm', 'flask'],
  ['caster', 'caster'], ['attack', 'attack'], ['defences', 'defences'], ['resistance', 'resistance'],
];
// fallback for untagged mods: keywords in stat ids
const BY_STAT: [RegExp, string][] = [
  [/fire/, 'fire'], [/cold/, 'cold'], [/lightning/, 'lightning'], [/chaos/, 'chaos'],
  [/energy_shield/, 'es'], [/armour|damage_reduction_rating/, 'armour'], [/evasion/, 'evasion'],
  [/life/, 'life'], [/mana/, 'mana'], [/critical/, 'critical'], [/speed/, 'speed'],
  [/strength|dexterity|intelligence|attribute/, 'attribute'], [/rarity|quantity/, 'rarity'],
  [/physical/, 'physical'], [/accuracy|attack/, 'attack'], [/spell|cast/, 'caster'], [/stun|block/, 'block'],
];

export function modKind(m: ModRow): string {
  // resistance to several elements (all / two elements) -> combined glyph
  if (m.tg?.includes('elemental_resistance') && ['fire', 'cold', 'lightning'].filter((e) => m.tg!.includes(e)).length > 1) return 'resistance';
  for (const [t, k] of BY_TAG) if (m.tg?.includes(t)) return k;
  const ids = m.st.map((s) => s[0]).join(' ');
  for (const [re, k] of BY_STAT) if (re.test(ids)) return k;
  return 'other';
}

export function modIcon(m: ModRow | undefined): string {
  const g = G[m ? modKind(m) : 'other'];
  return `<svg class="mi" viewBox="0 0 16 16" fill="currentColor" style="color:${g.color}" role="img" aria-label="${g.title}"><title>${g.title}</title>${g.body}</svg>`;
}
