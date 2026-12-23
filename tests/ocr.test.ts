// End-to-end in Node: screenshot -> OCR -> parse -> analysis. Must pass without manual corrections.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { createWorker, PSM, type Worker } from 'tesseract.js';
import { screenshotToLines } from '../src/ocr/pipeline';
import { parseLines } from '../src/parse';
import { Analyzer, type Settings } from '../src/analyze';
import type { Rgba } from '../src/ocr/preprocess';

let worker: Worker;
let an: Analyzer;
const S: Settings = { runePct: 18, quality: 20, goal: 'survive', league: 'Conquerors of Wraeclast', host: 'ru', minFactor: 0.9 };

beforeAll(async () => {
  an = new Analyzer(JSON.parse(fs.readFileSync('public/data/poe2-ru.json', 'utf8')));
  worker = await createWorker('rus', 1, { langPath: path.resolve('public/tessdata'), cachePath: path.resolve('.cache/tess'), gzip: true });
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, preserve_interword_spaces: '1' });
}, 60000);
afterAll(async () => worker?.terminate());

async function load(file: string, scale = 1): Promise<Rgba> {
  let im = sharp(file);
  if (scale !== 1) {
    const m = await sharp(file).metadata();
    im = im.resize(Math.round(m.width! * scale));
  }
  const { data, info } = await im.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: new Uint8ClampedArray(data) };
}

async function run(file: string, scale = 1) {
  const img = await load(file, scale);
  const { lines, timing } = await screenshotToLines(img, async (im) => {
    const png = await sharp(Buffer.from(im.data.buffer), { raw: { width: im.width, height: im.height, channels: 4 } }).png().toBuffer();
    const r = await worker.recognize(png, {}, { blocks: true });
    return (r.data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines));
  });
  const parsed = parseLines(an, lines);
  return { parsed, timing, analysis: an.analyze(parsed.item, S) };
}

const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(2);

describe('OCR fixtures', () => {
  it('guardian greathelm', async () => {
    const { parsed, analysis: a, timing } = await run('tests/fixtures/guardian-greathelm.webp');
    console.log('greathelm timing', timing);
    expect(parsed.item.baseName).toBe('Большой шлем стража');
    expect(parsed.item.shown).toEqual({ ar: 713 });
    expect(parsed.item.req).toEqual({ lvl: 62, str: 86 });
    expect(parsed.item.props).toHaveLength(6);
    expect(parsed.item.variants.map((v) => v.length)).toEqual([2, 1, 1]);
    expect(a.props.every((p) => p.match && !p.suspicious)).toBe(true);
    expect(a.variants.map((v) => `T${v.best?.info.tier} из ${v.best?.info.total}`)).toEqual(['T5 из 6', 'T5 из 7', 'T5 из 10']);
    near(a.variants[0].defences.ar, 1060);
    near(a.variants[1].defences.ar, 1277);
    near(a.variants[2].defences.ar, 964);
    expect(a.bestTier).toBe(2);
  }, 60000);

  it('gladiatorial helm', async () => {
    const { parsed, analysis: a, timing } = await run('tests/fixtures/gladiatorial-helm.webp');
    console.log('gladiator timing', timing);
    expect(parsed.item.shown).toEqual({ ar: 567, ev: 519 });
    expect(parsed.item.req).toEqual({ lvl: 80, str: 63, dex: 63 });
    expect(parsed.item.props).toHaveLength(6);
    expect(a.base?.ru).toBe('Шлем гладиатора');
    expect(a.props.every((p) => p.match && !p.suspicious)).toBe(true);
    expect(a.variants.map((v) => `T${v.best?.info.tier} из ${v.best?.info.total}`)).toEqual(['T7 из 10', 'T3 из 9', 'T1 из 3']);
    for (const v of a.variants) {
      near(v.defences.ar, 742);
      near(v.defences.ev, 679);
    }
    expect(a.bestTier).toBe(2);
  }, 60000);
});

describe('other resolutions (rescaled fixtures)', () => {
  for (const scale of [0.75, 1.5]) {
    it(`greathelm x${scale}`, async () => {
      const { analysis: a } = await run('tests/fixtures/guardian-greathelm.webp', scale);
      expect(a.base?.ru).toBe('Большой шлем стража');
      expect(a.variants.map((v) => `T${v.best?.info.tier} из ${v.best?.info.total}`)).toEqual(['T5 из 6', 'T5 из 7', 'T5 из 10']);
    }, 60000);
    it(`gladiator x${scale}`, async () => {
      const { analysis: a } = await run('tests/fixtures/gladiatorial-helm.webp', scale);
      expect(a.base?.ru).toBe('Шлем гладиатора');
      expect(a.variants.map((v) => `T${v.best?.info.tier} из ${v.best?.info.total}`)).toEqual(['T7 из 10', 'T3 из 9', 'T1 из 3']);
    }, 60000);
  }
});
