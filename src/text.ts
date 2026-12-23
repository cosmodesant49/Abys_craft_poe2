// Text normalisation shared by the data builder and the runtime matcher.

/** Lower-case, ё→е, collapse spaces, unify look-alike characters. */
export function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[‐‑‒–—−]/g, '-')
    .replace(/[“”«»„"]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Normalised stat template from stats.ndjson matcher ("+#% к сопротивлению огню" → "#% к сопротивлению огню"). */
export function normalizeTemplate(s: string): string {
  return normalizeText(s).replace(/[+-]?#/g, '#').replace(/\s*%/g, '%');
}

export interface Templated {
  template: string;
  values: number[];
}

// OCR digit look-alikes that can appear next to real digits.
const DIGIT_FIX: Record<string, string> = { о: '0', o: '0', з: '3', б: '6', $: '5', s: '5', l: '1', i: '1', '|': '1' };

/**
 * Replace numbers with '#', keep the numbers. Leading '+' / OCR garbage before the number is dropped.
 * Numbers are NOT corrected here, except obvious look-alike glyphs glued to digits.
 */
export function templatize(line: string): Templated {
  let s = normalizeText(line);
  // OCR often reads '+' as an apostrophe or backtick
  s = s.replace(/(^|\s)['`‘’^*]+(?=\d)/g, '$1');
  const values: number[] = [];
  const template = s
    .replace(/[+-]?\d+(?:[.,]\d+)?/g, (m) => {
      values.push(parseFloat(m.replace(',', '.')));
      return '#';
    })
    .replace(/\s*%/g, '%')
    .replace(/^[^#а-яa-z]+/, '')
    .replace(/[^а-яa-z%#)]+$/, '')
    .trim();
  return { template, values };
}

export { DIGIT_FIX };

/** Levenshtein distance (iterative, two rows). */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = new Array(b.length + 1);
  let cur = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    [prev, cur] = [cur, prev];
  }
  return prev[b.length];
}

export function similarity(a: string, b: string): number {
  const m = Math.max(a.length, b.length);
  return m ? 1 - levenshtein(a, b) / m : 1;
}
