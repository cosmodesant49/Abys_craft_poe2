// OCR lines (with position and colour) -> ItemInput.
import type { ItemInput } from './analyze';
import type { Analyzer } from './analyze';
import { normalizeText, similarity } from './text';
import type { InkKind } from './ocr/preprocess';

export interface OcrTextLine {
  text: string;
  confidence: number;
  x: number;
  y: number;
  w: number;
  h: number;
  kind: InkKind;
}

export type LineRole = 'base' | 'class' | 'defence' | 'quality' | 'req' | 'prop' | 'variant' | 'noise';

export interface ParsedLine extends OcrTextLine {
  role: LineRole;
  /** index of the variant group for role=variant */
  group?: number;
}

export interface ParseResult {
  item: ItemInput;
  lines: ParsedLine[];
}

const DEF_RE: [RegExp, 'ar' | 'ev' | 'es'][] = [
  [/^брон[яи]\s*[:;.,]?\s*(\d+)/, 'ar'],
  [/^уклонени[ея]\s*[:;.,]?\s*(\d+)/, 'ev'],
  [/^энергетическ\S*\s+щит\S*\s*[:;.,]?\s*(\d+)/, 'es'],
];

/** OCR sometimes glues a look-alike glyph to a number ("$19" -> "519"); only fix inside a defence line. */
function fixDigits(s: string): string {
  return s.replace(/(^|[\s:])([$sз]|б)(?=\d)/g, (_m, p, c) => p + ({ $: '5', s: '5', з: '3', б: '6' } as Record<string, string>)[c]);
}

export function parseLines(an: Analyzer, raw: OcrTextLine[]): ParseResult {
  const item: ItemInput = { shown: {}, quality: 0, req: {}, props: [], variants: [] };
  const lines: ParsedLine[] = raw.map((l) => ({ ...l, role: 'noise' as LineRole }));
  const classNames = Object.values(an.data.classes).map((c) => normalizeText(c.ru));
  let bestBase: { score: number; line?: ParsedLine; name?: string } = { score: 0 };

  for (const l of lines) {
    const t = normalizeText(l.text).replace(/^[^а-яa-z0-9+]+/, '');
    if (!t) continue;
    // defences
    const d = DEF_RE.find(([re]) => re.test(fixDigits(t)));
    if (d) {
      const m = d[0].exec(fixDigits(t))!;
      item.shown[d[1]] = +m[1];
      l.role = 'defence';
      continue;
    }
    const q = /^качество\s*[:;.,]?\s*\+?(\d+)%/.exec(t);
    if (q) {
      item.quality = +q[1];
      l.role = 'quality';
      continue;
    }
    if (/^требуетс/.test(t)) {
      const lvl = /уровень\s*(\d+)/.exec(t);
      const str = /(\d+)\s*сил/.exec(t);
      const dex = /(\d+)\s*ловк/.exec(t);
      const int = /(\d+)\s*инт/.exec(t);
      if (lvl) item.req.lvl = +lvl[1];
      if (str) item.req.str = +str[1];
      if (dex) item.req.dex = +dex[1];
      if (int) item.req.int = +int[1];
      l.role = 'req';
      continue;
    }
    if (classNames.includes(t)) {
      item.classRu = t;
      l.role = 'class';
      continue;
    }
    // stat lines
    const m = an.matcher.match(l.text);
    if (m) {
      l.role = l.kind === 'blue' ? 'prop' : l.kind === 'green' ? 'variant' : 'noise';
      if (l.role === 'noise' && l.kind === 'red') l.role = 'prop';
      continue;
    }
    // base name (yellow line, possibly with junk around)
    if (l.kind === 'yellow' || l.kind === 'green') {
      for (const b of an.data.bases) {
        const n = normalizeText(b.ru);
        if (Math.abs(n.length - t.length) > 6 && !t.includes(n)) continue;
        const s = t.includes(n) ? 1 : similarity(t, n);
        if (s > bestBase.score) bestBase = { score: s, line: l, name: b.ru };
      }
    }
  }
  if (bestBase.line && bestBase.score >= 0.8) {
    bestBase.line.role = 'base';
    item.baseName = bestBase.name;
  }

  // properties keep tooltip order
  item.props = lines.filter((l) => l.role === 'prop').map((l) => l.text);

  // variants: group consecutive green stat lines that sit close to each other
  const vs = lines.filter((l) => l.role === 'variant').sort((a, b) => a.y - b.y);
  let group = -1;
  let prev: ParsedLine | undefined;
  for (const l of vs) {
    const gap = prev ? l.y - (prev.y + prev.h) : Infinity;
    const lh = Math.max(l.h, prev?.h ?? 0);
    const sameCol = prev ? Math.abs(l.x + l.w / 2 - (prev.x + prev.w / 2)) < Math.max(l.w, prev.w) : false;
    if (!prev || gap > lh * 0.9 || !sameCol) {
      group++;
      item.variants.push([]);
    }
    l.group = group;
    item.variants[group].push(l.text);
    prev = l;
  }
  return { item, lines };
}
