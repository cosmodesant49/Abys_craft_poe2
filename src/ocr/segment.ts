// Find text lines in an ink map without OCR: smear horizontally, connected components, merge into lines.
import { type Box, type Gray, type Rgba, type InkKind, inkCensus } from './preprocess';

export interface Segment extends Box {
  kind: InkKind;
  census: Record<InkKind, number>;
  ink: number;
}

export interface SegmentOptions {
  thr?: number;
  smear?: number;
  minH?: number;
  maxH?: number;
}

/** Connected components of ink after horizontal smearing (joins letters into words/lines). */
export function findSegments(ink: Gray, img: Rgba, opt: SegmentOptions = {}): Segment[] {
  const { width: W, height: H, data } = ink;
  const thr = opt.thr ?? 100;
  const smear = opt.smear ?? Math.max(4, Math.round(Math.min(W, H) / 160));
  const minH = opt.minH ?? 7;
  const maxH = opt.maxH ?? Math.max(40, Math.round(H / 18));

  // horizontal smear: fill gaps shorter than `smear` between ink pixels in a row
  const on = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    let last = -1e9;
    const off = y * W;
    for (let x = 0; x < W; x++) {
      if (data[off + x] > thr) {
        if (x - last <= smear) for (let k = last + 1; k < x; k++) on[off + k] = 1;
        on[off + x] = 1;
        last = x;
      }
    }
  }

  // union-find over 4-connected pixels
  const label = new Int32Array(W * H).fill(-1);
  const parent: number[] = [];
  const find = (a: number): number => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (!on[p]) continue;
      const left = x > 0 && on[p - 1] ? label[p - 1] : -1;
      const up = y > 0 && on[p - W] ? label[p - W] : -1;
      if (left < 0 && up < 0) {
        label[p] = parent.length;
        parent.push(parent.length);
      } else if (left >= 0 && up >= 0) {
        const a = find(left), b = find(up);
        if (a !== b) parent[b] = a;
        label[p] = a;
      } else label[p] = left >= 0 ? left : up;
    }
  }
  const boxes = new Map<number, { x0: number; y0: number; x1: number; y1: number; ink: number }>();
  for (let p = 0; p < W * H; p++) {
    if (label[p] < 0) continue;
    const r = find(label[p]);
    const x = p % W, y = (p / W) | 0;
    let b = boxes.get(r);
    if (!b) boxes.set(r, (b = { x0: x, y0: y, x1: x, y1: y, ink: 0 }));
    if (x < b.x0) b.x0 = x;
    if (x > b.x1) b.x1 = x;
    if (y < b.y0) b.y0 = y;
    if (y > b.y1) b.y1 = y;
    if (data[p] > thr) b.ink++;
  }

  let comps = [...boxes.values()]
    .map((b) => ({ x: b.x0, y: b.y0, w: b.x1 - b.x0 + 1, h: b.y1 - b.y0 + 1, ink: b.ink }))
    .filter((b) => b.h >= 3 && b.h <= maxH * 1.6);

  comps = mergeIntoLines(comps);
  const out: Segment[] = [];
  for (const c of comps) {
    if (c.h < minH || c.h > maxH) continue;
    if (c.w < c.h * 1.2) continue; // too narrow for a text line
    const dens = c.ink / (c.w * c.h);
    if (dens < 0.06 || dens > 0.6) continue;
    const census = inkCensus(img, c);
    const total = census.blue + census.green + census.red + census.yellow;
    if (total < 8) continue;
    const kind = (Object.keys(census) as InkKind[]).reduce((a, b) => (census[b] > census[a] ? b : a));
    out.push({ ...c, kind, census });
  }
  out.sort((a, b) => a.y - b.y || a.x - b.x);
  return out;
}

type C = Box & { ink: number };

/** Merge components that sit on the same line and are close horizontally. */
function mergeIntoLines(comps: C[]): C[] {
  comps.sort((a, b) => a.x - b.x);
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < comps.length; i++) {
      for (let j = i + 1; j < comps.length; j++) {
        const a = comps[i], b = comps[j];
        const ov = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        const minh = Math.min(a.h, b.h);
        if (ov < minh * 0.5) continue;
        const hmax = Math.max(a.h, b.h);
        const gap = Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w);
        if (gap > hmax * 1.2) continue;
        // similar heights only (avoid swallowing tall junk)
        if (Math.max(a.h, b.h) > minh * 2.2 && minh < 10) continue;
        const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
        comps[i] = { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y, ink: a.ink + b.ink };
        comps.splice(j, 1);
        changed = true;
        j--;
      }
    }
  }
  return comps;
}
