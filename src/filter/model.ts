// Loot filter model: rules <-> .filter text, and "which rule catches this item".
// Syntax: https://www.pathofexile.com/item-filter/about (shared PoE1/PoE2 reference).

export type RGBA = [number, number, number, number];
export const ICON_COLOURS = ['Red', 'Green', 'Blue', 'Brown', 'White', 'Yellow', 'Cyan', 'Grey', 'Orange', 'Pink', 'Purple'] as const;
export const ICON_SHAPES = ['Circle', 'Diamond', 'Hexagon', 'Square', 'Star', 'Triangle', 'Cross', 'Moon', 'Raindrop', 'Kite', 'Pentagon', 'UpsideDownHouse'] as const;
export type Colour = (typeof ICON_COLOURS)[number];
export type Shape = (typeof ICON_SHAPES)[number];

export const COLOUR_RU: Record<Colour, string> = {
  Red: 'красный', Green: 'зелёный', Blue: 'синий', Brown: 'коричневый', White: 'белый', Yellow: 'жёлтый',
  Cyan: 'бирюзовый', Grey: 'серый', Orange: 'оранжевый', Pink: 'розовый', Purple: 'фиолетовый',
};
export const SHAPE_RU: Record<Shape, string> = {
  Circle: 'круг', Diamond: 'ромб', Hexagon: 'шестиугольник', Square: 'квадрат', Star: 'звезда', Triangle: 'треугольник',
  Cross: 'крест', Moon: 'луна', Raindrop: 'капля', Kite: 'воздушный змей', Pentagon: 'пятиугольник', UpsideDownHouse: 'домик',
};
/** approximate on-screen colours for previews */
export const COLOUR_CSS: Record<Colour, string> = {
  Red: '#ff4040', Green: '#40d040', Blue: '#4080ff', Brown: '#a0703c', White: '#ffffff', Yellow: '#ffe040',
  Cyan: '#40e0e0', Grey: '#a0a0a0', Orange: '#ff9a30', Pink: '#ff80c0', Purple: '#b060ff',
};

export interface Style {
  font?: number;
  text?: RGBA;
  border?: RGBA;
  bg?: RGBA;
  sound?: { id: number; vol: number };
  /** CustomAlertSound(Optional) file name (next to the .filter) and volume 0-300 */
  custom?: { file: string; vol: number; optional: boolean };
  icon?: { size: 0 | 1 | 2; colour: Colour; shape: Shape };
  beam?: { colour: Colour; temp: boolean };
}

export interface Cond {
  key: string;
  op?: string;
  vals: string[];
}

export interface Rule {
  id: string;
  /** section title on the page */
  cat: string;
  title: string;
  action: 'Show' | 'Hide';
  cont?: boolean;
  conds: Cond[];
  style: Style;
  /** generated stackable tier (S..E) — items can be moved between such rules */
  tier?: string;
  /** generated unique-base tier: bases can be moved between such rules */
  utier?: 'top' | 'mid' | 'low';
  /** lines we don't understand (kept as is on export) */
  extra?: string[];
}

const STYLE_KEYS = new Set(['SetFontSize', 'SetTextColor', 'SetBorderColor', 'SetBackgroundColor', 'PlayAlertSound', 'PlayAlertSoundPositional', 'MinimapIcon', 'PlayEffect', 'CustomAlertSound', 'CustomAlertSoundOptional']);
/** conditions whose values are names (quoted on export) */
const QUOTED = new Set(['Class', 'BaseType', 'HasExplicitMod', 'HasEnchantment', 'HasImplicitMod']);

// ---------------------------------------------------------------- export

const rgba = (c: RGBA) => c.join(' ');
const q = (s: string) => `"${s.replace(/"/g, '')}"`;

export function condLine(c: Cond): string {
  const vals = QUOTED.has(c.key) ? c.vals.map(q) : c.vals;
  return `${c.key}${c.op ? ' ' + c.op : ''} ${vals.join(' ')}`.trimEnd();
}

export function styleLines(s: Style): string[] {
  const out: string[] = [];
  if (s.font) out.push(`SetFontSize ${s.font}`);
  if (s.text) out.push(`SetTextColor ${rgba(s.text)}`);
  if (s.border) out.push(`SetBorderColor ${rgba(s.border)}`);
  if (s.bg) out.push(`SetBackgroundColor ${rgba(s.bg)}`);
  if (s.sound) out.push(`PlayAlertSound ${s.sound.id} ${s.sound.vol}`);
  // custom file overrides PlayAlertSound; the Optional form falls back to it when the file is missing
  if (s.custom) out.push(`${s.custom.optional ? 'CustomAlertSoundOptional' : 'CustomAlertSound'} "${s.custom.file.replace(/"/g, '')}" ${s.custom.vol}`);
  if (s.icon) out.push(`MinimapIcon ${s.icon.size} ${s.icon.colour} ${s.icon.shape}`);
  if (s.beam) out.push(`PlayEffect ${s.beam.colour}${s.beam.temp ? ' Temp' : ''}`);
  return out;
}

export function toFilterText(rules: Rule[], header: string[]): string {
  const lines = header.map((h) => `# ${h}`);
  let cat = '';
  for (const r of rules) {
    if (r.cat !== cat) {
      cat = r.cat;
      lines.push('', `#===== ${cat} =====`);
    }
    if (r.conds.some((c) => c.key === 'BaseType' && !c.vals.length)) continue; // empty tier: nothing to match
    lines.push('', `# ${r.title}`, r.action);
    for (const c of r.conds) lines.push('    ' + condLine(c));
    for (const l of styleLines(r.style)) lines.push('    ' + l);
    for (const l of r.extra ?? []) lines.push('    ' + l);
    if (r.cont) lines.push('    Continue');
  }
  return lines.join('\n') + '\n';
}

// ---------------------------------------------------------------- import

/** Split a line into tokens; quoted strings stay together. */
export function tokens(line: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) out.push(m[1] ?? m[2]);
  return out;
}

const OPS = new Set(['=', '!', '!=', '<=', '>=', '<', '>', '==']);
const num = (s: string | undefined, d = 0) => (s !== undefined && !Number.isNaN(+s) ? +s : d);
const colour = (t: string[], defA: number): RGBA => [num(t[0]), num(t[1]), num(t[2]), num(t[3], defA)];

export function parseFilter(text: string): Rule[] {
  const rules: Rule[] = [];
  let cur: Rule | null = null;
  let comment = '';
  let cat = 'Импорт';
  let n = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+$/, '');
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('#')) {
      // comments at the start of a line (not inside a block) name the next block or open a section
      if (/^\s/.test(line)) continue;
      const body = trimmed.replace(/^#+\s*/, '');
      const c = body.replace(/=+/g, '').trim();
      if (!c) continue;
      if (/^=+/.test(body)) {
        cat = c;
        comment = '';
      } else comment = c;
      continue;
    }
    const noComment = trimmed.replace(/\s+#.*$/, '');
    const t = tokens(noComment);
    const head = t[0];
    if (head === 'Show' || head === 'Hide' || head === 'Minimal') {
      cur = { id: `imp${n++}`, cat, title: comment || `Правило ${n}`, action: head === 'Hide' ? 'Hide' : 'Show', conds: [], style: {} };
      rules.push(cur);
      comment = '';
      continue;
    }
    if (!cur) continue;
    if (head === 'Continue') {
      cur.cont = true;
      continue;
    }
    if (STYLE_KEYS.has(head)) {
      const a = t.slice(1);
      const s = cur.style;
      if (head === 'SetFontSize') s.font = num(a[0], 32);
      else if (head === 'SetTextColor') s.text = colour(a, 255);
      else if (head === 'SetBorderColor') s.border = colour(a, 255);
      else if (head === 'SetBackgroundColor') s.bg = colour(a, 240);
      else if (head === 'CustomAlertSound' || head === 'CustomAlertSoundOptional') {
        if (a[0] && a[0] !== 'None') s.custom = { file: a[0], vol: num(a[1], 100), optional: head === 'CustomAlertSoundOptional' };
      } else if (head.startsWith('PlayAlertSound')) {
        if (a[0] !== 'None') s.sound = { id: num(a[0], 1), vol: num(a[1], 50) };
      } else if (head === 'MinimapIcon') {
        const size = num(a[0], -1);
        if (size >= 0) s.icon = { size: Math.min(2, size) as 0 | 1 | 2, colour: (a[1] as Colour) ?? 'White', shape: (a[2] as Shape) ?? 'Circle' };
      } else if (head === 'PlayEffect') {
        if (a[0] !== 'None') s.beam = { colour: (a[0] as Colour) ?? 'White', temp: a[1] === 'Temp' };
      }
      continue;
    }
    if (/^[A-Z][A-Za-z]+$/.test(head) && t.length > 1 && !/Sound|Drop|Custom/.test(head)) {
      const rest = t.slice(1);
      const op = OPS.has(rest[0]) ? rest.shift() : undefined;
      cur.conds.push({ key: head, op, vals: rest });
      continue;
    }
    (cur.extra ??= []).push(noComment);
  }
  return rules;
}

// ---------------------------------------------------------------- matching (for the preview)

export interface ProbeItem {
  cls?: string;
  base: string;
  rarity: 'Normal' | 'Magic' | 'Rare' | 'Unique';
  ilvl: number;
  area: number;
  stack: number;
  quality: number;
  waystoneTier?: number;
}

const RARITY = ['Normal', 'Magic', 'Rare', 'Unique'];
function cmp(op: string | undefined, a: number, b: number): boolean {
  switch (op) {
    case '>': return a > b;
    case '<': return a < b;
    case '>=': return a >= b;
    case '<=': return a <= b;
    case '!':
    case '!=': return a !== b;
    default: return a === b;
  }
}

/** null = we cannot evaluate this condition from the probe (treated as not matching) */
function condMatches(c: Cond, it: ProbeItem): boolean | null {
  const nums = (v: number) => c.vals.some((x) => cmp(c.op, v, +x));
  switch (c.key) {
    case 'Class': {
      if (!it.cls) return false;
      const hit = c.op === '==' ? c.vals.includes(it.cls) : c.vals.some((v) => it.cls!.includes(v));
      return c.op === '!' || c.op === '!=' ? !hit : hit;
    }
    case 'BaseType': {
      const hit = c.op === '==' ? c.vals.includes(it.base) : c.vals.some((v) => it.base.includes(v));
      return c.op === '!' || c.op === '!=' ? !hit : hit;
    }
    case 'Rarity': {
      const r = RARITY.indexOf(it.rarity);
      return c.vals.some((v) => (c.op && c.op !== '=' && c.op !== '==' ? cmp(c.op, r, RARITY.indexOf(v)) : v === it.rarity));
    }
    case 'ItemLevel': return nums(it.ilvl);
    case 'AreaLevel': return nums(it.area);
    case 'StackSize': return nums(it.stack);
    case 'Quality': return nums(it.quality);
    case 'WaystoneTier': return it.waystoneTier !== undefined ? nums(it.waystoneTier) : false;
    default: return null;
  }
}

export interface MatchResult {
  rule: Rule | null;
  show: boolean;
  style: Style;
  /** rules that applied (with Continue) */
  chain: Rule[];
  /** conditions skipped because the preview can't evaluate them */
  unknown: string[];
}

export function matchItem(rules: Rule[], it: ProbeItem): MatchResult {
  let style: Style = {};
  const chain: Rule[] = [];
  const unknown = new Set<string>();
  for (const r of rules) {
    let ok = true;
    for (const c of r.conds) {
      const m = condMatches(c, it);
      if (m === null) {
        unknown.add(c.key);
        ok = false;
        break;
      }
      if (!m) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    style = { ...style, ...r.style };
    chain.push(r);
    if (!r.cont) return { rule: r, show: r.action === 'Show', style, chain, unknown: [...unknown] };
  }
  const last = chain[chain.length - 1] ?? null;
  return { rule: last, show: last ? last.action === 'Show' : true, style, chain, unknown: [...unknown] };
}
