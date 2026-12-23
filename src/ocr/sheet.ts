// Stack line crops into one normalised "sheet" image so Tesseract runs once.
import { type Gray, type Rgba, renderForOcr, padBox } from './preprocess';
import type { Segment } from './segment';

export interface SheetSlot {
  seg: Segment;
  y0: number;
  y1: number;
}

export interface Sheet {
  image: Rgba;
  slots: SheetSlot[];
}

export const TARGET_H = 42;

export function buildSheet(ink: Gray, segs: Segment[], gap = 26, margin = 20): Sheet {
  const crops = segs.map((s) => {
    const pad = Math.max(2, Math.round(s.h * 0.18));
    const box = padBox(s, pad, ink.width, ink.height);
    const scale = Math.min(5, Math.max(1.2, TARGET_H / s.h));
    return { s, img: renderForOcr(ink, box, scale) };
  });
  const W = Math.max(64, ...crops.map((c) => c.img.width)) + margin * 2;
  const H = crops.reduce((a, c) => a + c.img.height + gap, margin * 2);
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  const slots: SheetSlot[] = [];
  let y = margin;
  for (const c of crops) {
    for (let yy = 0; yy < c.img.height; yy++) {
      const src = yy * c.img.width * 4;
      const dst = ((y + yy) * W + margin) * 4;
      data.set(c.img.data.subarray(src, src + c.img.width * 4), dst);
    }
    slots.push({ seg: c.s, y0: y, y1: y + c.img.height });
    y += c.img.height + gap;
  }
  return { image: { width: W, height: H, data }, slots };
}

export interface OcrLine {
  text: string;
  confidence: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

/** Assign OCR lines back to slots by vertical centre. Several OCR lines in one slot are joined. */
export function mapLines(sheet: Sheet, lines: OcrLine[]): { seg: Segment; text: string; confidence: number }[] {
  const res = sheet.slots.map((s) => ({ seg: s.seg, parts: [] as OcrLine[] }));
  for (const l of lines) {
    const cy = (l.bbox.y0 + l.bbox.y1) / 2;
    const i = sheet.slots.findIndex((s) => cy >= s.y0 - 6 && cy <= s.y1 + 6);
    if (i >= 0) res[i].parts.push(l);
  }
  return res
    .filter((r) => r.parts.length)
    .map((r) => ({
      seg: r.seg,
      text: r.parts.sort((a, b) => a.bbox.x0 - b.bbox.x0).map((p) => p.text.trim()).join(' '),
      confidence: Math.min(...r.parts.map((p) => p.confidence)),
    }));
}
