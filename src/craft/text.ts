// Russian display text for mods: templates from Exiled Exchange 2 (stat id -> "# к максимуму здоровья").
import type { DataFile, ModRow, StatEntry } from '../types';

let perMinuteCache: { data: DataFile; set: Set<string> } | null = null;
const perMinute = (data: DataFile) => {
  if (perMinuteCache?.data !== data) perMinuteCache = { data, set: new Set(data.perMinute ?? []) };
  return perMinuteCache.set;
};

/** Value as the game shows it: per-minute stats are shown per second. */
export function shownValue(data: DataFile, stat: string, v: number): number {
  return perMinute(data).has(stat) ? Math.round((v / 60) * 10) / 10 : v;
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const range = (a: number, b: number) => (a === b ? fmt(a) : `(${fmt(Math.min(a, b))}–${fmt(Math.max(a, b))})`);

/** Text of a mod; with `vals` shows the rolled values, otherwise the ranges. */
export function modText(data: DataFile, mod: ModRow, vals?: number[]): string {
  const parts: string[] = [];
  let i = 0;
  while (i < mod.st.length) {
    const [id, lo, hi] = mod.st[i];
    // negative values use the "снижение" template with absolute numbers
    const neg = (vals ? vals[i] < 0 : hi <= 0 && lo < 0) && !!data.txNeg?.[id];
    const tpl = neg ? data.txNeg[id] : data.tx[id];
    const show = (k: number, v: number) => {
      const x = shownValue(data, mod.st[k][0], v);
      return neg ? Math.abs(x) : x;
    };
    if (!tpl) {
      parts.push(`${id} ${vals ? fmt(show(i, vals[i])) : range(show(i, lo), show(i, hi))}`);
      i++;
      continue;
    }
    let k = i;
    const text = tpl.replace(/#/g, () => {
      const s = mod.st[k];
      const v = s ? (vals ? fmt(show(k, vals[k])) : range(show(k, s[1]), show(k, s[2]))) : '#';
      k++;
      return v;
    });
    parts.push(signFix(text));
    i = Math.max(k, i + 1);
  }
  return parts.join(' · ');
}

/** EE2 matchers drop the "+" of flat bonuses; the game shows "+38 к …" and "+27% к …". */
function signFix(t: string): string {
  return t.replace(/^(\(?\d[\d.–()]*\)?%?) к /, '+$1 к ');
}

/** Range of a whole family: lowest tier min .. highest tier max (for headings). */
export function familyText(data: DataFile, fam: ModRow[]): string {
  const lo = fam[0], hi = fam[fam.length - 1];
  const merged: ModRow = { ...hi, st: hi.st.map(([id], j) => [id, lo.st[j]?.[1] ?? hi.st[j][1], hi.st[j][2]]) };
  return modText(data, merged);
}

/** stat id -> trade ids (explicit / desecrated), reverse of data.stats */
export function tradeIds(data: DataFile): Map<string, StatEntry> {
  const m = new Map<string, StatEntry>();
  for (const list of Object.values(data.stats))
    for (const e of list) {
      const cur = m.get(e.s);
      if (!cur || (!cur.ex && e.ex)) m.set(e.s, e);
    }
  return m;
}
