// Pure pixel filters. Input: RGBA bytes. Output: single-channel "ink" map (0..255, 255 = text).

export interface Rgba {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
}

export interface Gray {
  width: number;
  height: number;
  data: Uint8Array;
}

export type Layer = 'blue' | 'green' | 'bright' | 'text';

const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

/** Blue property text: v = (B - max(R,G)*0.55 - 20) * 1.6; 0 if B < R or B < G. */
export function blueInk(r: number, g: number, b: number): number {
  if (b < r || b < g) return 0;
  return clamp((b - Math.max(r, g) * 0.55 - 20) * 1.6);
}

/** Pale green Well of Souls text: v = G*1.3 - 20; 0 if |R-B| > 75 or G < 90. */
export function greenInk(r: number, g: number, b: number): number {
  if (Math.abs(r - b) > 75 || g < 90) return 0;
  // Extra guard (not in the original spec): the text is a pale, low-saturation green;
  // the forest background is saturated green and otherwise leaks through.
  if (Math.max(r, g, b) - Math.min(r, g, b) > 60) return 0;
  return clamp(g * 1.3 - 20);
}

/** Bright neutral/yellow text (labels, base name, requirements). Dim see-through text is dropped. */
export function brightInk(r: number, g: number, b: number): number {
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  return clamp((lum - 95) * 2.2);
}

/** Red numbers (unmet requirements). */
export function redInk(r: number, g: number, b: number): number {
  if (r < 130) return 0;
  return clamp((r - Math.max(g, b) - 40) * 3);
}

/** Yellow base-type name of a rare item. */
export function yellowInk(r: number, g: number, b: number): number {
  if (r < 150 || g < 150 || Math.abs(r - g) > 35 || b > r - 50) return 0;
  return clamp((Math.min(r, g) - 110) * 2);
}

/** Union of all coloured text inks: one OCR pass, colour of each line is classified afterwards. */
export function textInk(r: number, g: number, b: number): number {
  return Math.max(blueInk(r, g, b), greenInk(r, g, b), redInk(r, g, b), yellowInk(r, g, b));
}

export type InkKind = 'blue' | 'green' | 'red' | 'yellow';
export const KIND_INK: Record<InkKind, (r: number, g: number, b: number) => number> = {
  blue: blueInk,
  green: greenInk,
  red: redInk,
  yellow: yellowInk,
};

const INK: Record<Layer, (r: number, g: number, b: number) => number> = {
  blue: blueInk,
  green: greenInk,
  bright: brightInk,
  text: textInk,
};

/** Count strong pixels of each ink kind inside a box (to classify the colour of an OCR line). */
export function inkCensus(img: Rgba, box: Box, thr = 120): Record<InkKind, number> {
  const res: Record<InkKind, number> = { blue: 0, green: 0, red: 0, yellow: 0 };
  const x1 = Math.min(img.width, box.x + box.w), y1 = Math.min(img.height, box.y + box.h);
  for (let y = Math.max(0, box.y); y < y1; y++) {
    for (let x = Math.max(0, box.x); x < x1; x++) {
      const i = (y * img.width + x) * 4;
      const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
      for (const k of ['blue', 'green', 'red', 'yellow'] as InkKind[]) if (KIND_INK[k](r, g, b) > thr) res[k]++;
    }
  }
  return res;
}

export function inkMap(img: Rgba, layer: Layer): Gray {
  const f = INK[layer];
  const out = new Uint8Array(img.width * img.height);
  const d = img.data;
  for (let i = 0, p = 0; p < out.length; i += 4, p++) out[p] = f(d[i], d[i + 1], d[i + 2]);
  return { width: img.width, height: img.height, data: out };
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Crop, upscale (bilinear) and invert to black text on white, as RGBA for Tesseract. */
export function renderForOcr(ink: Gray, box: Box, scale = 3): Rgba {
  const W = Math.max(1, Math.round(box.w * scale));
  const H = Math.max(1, Math.round(box.h * scale));
  const out = new Uint8ClampedArray(W * H * 4);
  const src = ink.data;
  const sw = ink.width;
  const maxX = Math.min(ink.width - 1, box.x + box.w - 1);
  const maxY = Math.min(ink.height - 1, box.y + box.h - 1);
  for (let y = 0; y < H; y++) {
    const fy = box.y + (y + 0.5) / scale - 0.5;
    const y0 = Math.max(box.y, Math.min(maxY, Math.floor(fy)));
    const y1 = Math.min(maxY, y0 + 1);
    const ty = Math.min(1, Math.max(0, fy - y0));
    for (let x = 0; x < W; x++) {
      const fx = box.x + (x + 0.5) / scale - 0.5;
      const x0 = Math.max(box.x, Math.min(maxX, Math.floor(fx)));
      const x1 = Math.min(maxX, x0 + 1);
      const tx = Math.min(1, Math.max(0, fx - x0));
      const a = src[y0 * sw + x0], b = src[y0 * sw + x1], c = src[y1 * sw + x0], d = src[y1 * sw + x1];
      const v = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
      const o = (y * W + x) * 4;
      const inv = 255 - v;
      out[o] = out[o + 1] = out[o + 2] = inv;
      out[o + 3] = 255;
    }
  }
  return { width: W, height: H, data: out };
}

/** Row bands that contain ink: used to find text blocks of a given colour. */
export function inkRows(ink: Gray, box: Box, thr = 110, minPx = 2): number[] {
  const rows: number[] = new Array(box.h).fill(0);
  for (let y = 0; y < box.h; y++) {
    let n = 0;
    const off = (box.y + y) * ink.width;
    for (let x = box.x; x < box.x + box.w; x++) if (ink.data[off + x] > thr) n++;
    rows[y] = n >= minPx ? n : 0;
  }
  return rows;
}

/** Bounding box of ink pixels inside box (null if none). */
export function inkBounds(ink: Gray, box: Box, thr = 110): Box | null {
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let y = box.y; y < box.y + box.h; y++) {
    const off = y * ink.width;
    for (let x = box.x; x < box.x + box.w; x++) {
      if (ink.data[off + x] > thr) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

export function padBox(b: Box, pad: number, W: number, H: number): Box {
  const x = Math.max(0, b.x - pad), y = Math.max(0, b.y - pad);
  return { x, y, w: Math.min(W, b.x + b.w + pad) - x, h: Math.min(H, b.y + b.h + pad) - y };
}
