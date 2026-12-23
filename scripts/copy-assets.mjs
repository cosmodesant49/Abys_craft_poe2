// Copies the Tesseract worker, LSTM cores and the Russian language file into public/ so nothing loads from a CDN.
import fs from 'node:fs';
import path from 'node:path';
const out = path.resolve('public/tesseract');
fs.mkdirSync(path.join(out, 'core'), { recursive: true });
fs.copyFileSync('node_modules/tesseract.js/dist/worker.min.js', path.join(out, 'worker.min.js'));
for (const f of fs.readdirSync('node_modules/tesseract.js-core')) {
  if (/-lstm\.wasm\.js$/.test(f)) fs.copyFileSync(path.join('node_modules/tesseract.js-core', f), path.join(out, 'core', f));
}
fs.mkdirSync('public/tessdata', { recursive: true });
fs.copyFileSync('node_modules/@tesseract.js-data/rus/4.0.0/rus.traineddata.gz', 'public/tessdata/rus.traineddata.gz');
console.log('tesseract assets copied');
