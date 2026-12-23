export interface ModRow {
  id: string;
  /** p = prefix, s = suffix */
  t: 'p' | 's';
  /** 1 = desecrated (abyss) domain */
  d: 0 | 1;
  g: string[];
  lvl: number;
  /** [stat id, min, max] */
  st: [string, number, number][];
  /** ordered spawn weights [tag, weight] */
  sw: [string, number][];
  ess?: 1;
}

export interface BaseRow {
  id: string;
  en: string;
  ru: string;
  cls: string;
  tags: string[];
  ar: number;
  ev: number;
  es: number;
  /** [level, str, dex, int] */
  req: [number, number, number, number];
  drop: number;
}

export interface RuneRow {
  id: string;
  ru: string;
  lvl: number;
  pct: number;
}

export interface StatEntry {
  /** internal stat id (as in mods.json) */
  s: string;
  /** trade id explicit.stat_… */
  ex?: string;
  /** trade id desecrated.stat_… */
  de?: string;
  /** matcher describes the negated form ("снижение" instead of "повышение") */
  neg?: 1;
}

export interface DataFile {
  built: string;
  sources: Record<string, string>;
  classes: Record<string, ClassRow>;
  bases: BaseRow[];
  mods: ModRow[];
  runes: RuneRow[];
  /** normalised template ("# к максимуму здоровья") -> candidates */
  stats: Record<string, StatEntry[]>;
}

export interface ClassRow {
  /** singular Russian class name as shown in the tooltip ("Шлем") */
  ru: string;
  /** trade category option ("armour.helmet") */
  trade: string;
}
