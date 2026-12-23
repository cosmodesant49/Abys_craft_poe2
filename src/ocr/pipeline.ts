// Screenshot -> OCR text lines. The recogniser is injected (browser worker or node in tests).
import { inkMap, type Rgba } from './preprocess';
import { findSegments } from './segment';
import { buildSheet, mapLines, type OcrLine } from './sheet';
import type { OcrTextLine } from '../parse';

export type Recognize = (img: Rgba) => Promise<OcrLine[]>;

export interface PipelineTiming {
  prepare: number;
  ocr: number;
  segments: number;
}

export async function screenshotToLines(img: Rgba, recognize: Recognize): Promise<{ lines: OcrTextLine[]; timing: PipelineTiming }> {
  const t0 = performance.now();
  const ink = inkMap(img, 'text');
  let segs = findSegments(ink, img);
  // drop specks: keep segments at least ~60% of the typical text height
  const hs = segs.filter((s) => s.w > s.h * 4).map((s) => s.h).sort((a, b) => a - b);
  const typical = hs.length ? hs[Math.floor(hs.length * 0.75)] : 0;
  if (typical) segs = segs.filter((s) => s.h >= typical * 0.6);
  const sheet = buildSheet(ink, segs);
  const t1 = performance.now();
  const raw = await recognize(sheet.image);
  const t2 = performance.now();
  const lines = mapLines(sheet, raw).map((m) => ({
    text: m.text,
    confidence: m.confidence,
    x: m.seg.x,
    y: m.seg.y,
    w: m.seg.w,
    h: m.seg.h,
    kind: m.seg.kind,
  }));
  return { lines, timing: { prepare: t1 - t0, ocr: t2 - t1, segments: segs.length } };
}
