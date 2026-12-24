// Tesseract in a Web Worker; all files are served from this site.
import { createWorker, PSM, type Worker } from 'tesseract.js';
import type { Rgba } from './preprocess';
import type { OcrLine } from './sheet';

let workerP: Promise<Worker> | null = null;
let onProgress: (status: string, p: number) => void = () => {};

export function setProgress(fn: (status: string, p: number) => void) {
  onProgress = fn;
}

const STATUS: Record<string, string> = {
  'loading tesseract core': 'Загрузка распознавателя',
  'initializing tesseract': 'Запуск распознавателя',
  'loading language traineddata': 'Загрузка русского языка (один раз, ~9 МБ)',
  'loading language traineddata (from cache)': 'Русский язык из кэша',
  'initializing api': 'Подготовка',
  'recognizing text': 'Распознавание текста',
};

export function getWorker(): Promise<Worker> {
  if (!workerP) {
    const base = new URL(import.meta.env.BASE_URL, location.href).href;
    // Single-file build: worker, core and language data are embedded in the page as one script.
    const embedded = (window as unknown as { __POE2_WORKER_SRC?: string }).__POE2_WORKER_SRC;
    const paths = embedded
      ? {
          workerPath: URL.createObjectURL(new Blob([embedded], { type: 'application/javascript' })),
          workerBlobURL: false,
          langPath: 'embedded',
          cacheMethod: 'none',
        }
      : { workerPath: base + 'tesseract/worker.min.js', corePath: base + 'tesseract/core', langPath: base + 'tessdata' };
    workerP = (async () => {
      const w = await createWorker('rus', 1, {
        ...paths,
        gzip: true,
        logger: (m: { status: string; progress: number }) => onProgress(STATUS[m.status] ?? m.status, m.progress),
      });
      await w.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, preserve_interword_spaces: '1' });
      return w;
    })();
    workerP.catch(() => (workerP = null));
  }
  return workerP;
}

export async function recognize(img: Rgba): Promise<OcrLine[]> {
  const w = await getWorker();
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  const r = await w.recognize(c, {}, { blocks: true });
  return (r.data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines)) as OcrLine[];
}

export async function fileToRgba(blob: Blob): Promise<Rgba> {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  const d = ctx.getImageData(0, 0, c.width, c.height);
  return { width: d.width, height: d.height, data: d.data };
}
