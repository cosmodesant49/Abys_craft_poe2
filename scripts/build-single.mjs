// Pack dist/ into one self-contained HTML file that works from file:// (no server, no network).
// Usage: npm run build && node scripts/build-single.mjs [out.html]
import fs from 'node:fs';
import path from 'node:path';

const out = path.resolve(process.argv[2] ?? 'dist-single/poe2-tier.html');
const dist = path.resolve('dist');
let html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');

// JSON/JS text that is safe inside an inline <script>
const safe = (s) => s.replace(/<\/(script)/gi, '<\/$1').replace(/<!--/g, '<\!--');

// worker = tesseract core (wasm embedded) + fetch shim serving rus.traineddata.gz + tesseract worker
const core = fs.readFileSync(path.join(dist, 'tesseract/core/tesseract-core-simd-lstm.wasm.js'), 'utf8');
const lang = fs.readFileSync(path.join(dist, 'tessdata/rus.traineddata.gz')).toString('base64');
const worker = fs.readFileSync(path.join(dist, 'tesseract/worker.min.js'), 'utf8');
const shim = `;(function(){var L=${JSON.stringify(lang)};var f=self.fetch.bind(self);self.fetch=function(u,o){if(String(u).endsWith('rus.traineddata.gz')){var b=atob(L),a=new Uint8Array(b.length);for(var i=0;i<b.length;i++)a[i]=b.charCodeAt(i);return Promise.resolve(new Response(a));}return f(u,o);};})();\n`;
const workerSrc = core + '\n;self.TesseractCore=TesseractCore;\n' + shim + worker;

const data = fs.readFileSync(path.join(dist, 'data/poe2-ru.json'), 'utf8');
const filterData = fs.readFileSync(path.join(dist, 'data/filter-ru.json'), 'utf8');
JSON.parse(filterData);
JSON.parse(data); // validate

// icons are not inlined (~7 MB): load them from the published site when online
const ICON_BASE = process.env.ICON_BASE ?? 'https://cosmodesant49.github.io/Abys_craft_poe2/icons/';
const inject =
  `<script>window.__POE2_ICON_BASE=${JSON.stringify(ICON_BASE)};</script>\n` +
  `<script>window.__POE2_DATA=${safe(data)};</script>\n` +
  `<script>window.__POE2_FILTER=${safe(filterData)};</script>\n` +
  `<script>window.__POE2_WORKER_SRC=${safe(JSON.stringify(workerSrc))};</script>\n`;

html = html.replace(/<script type="module" crossorigin src="\.\/(assets\/[^"]+\.js)"><\/script>/, (_, f) => {
  const js = fs.readFileSync(path.join(dist, f), 'utf8');
  if (/<\/script/i.test(js)) throw new Error('bundle contains </script');
  return inject + `<script type="module">${js}</script>`;
});
html = html.replace(/<link rel="stylesheet" crossorigin href="\.\/(assets\/[^"]+\.css)">/, (_, f) => `<style>${fs.readFileSync(path.join(dist, f), 'utf8')}</style>`);
if (/(src|href)="\.\//.test(html)) throw new Error('unresolved local reference left in html');

fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, html);
console.log(`${out}: ${(fs.statSync(out).size / 1e6).toFixed(1)} MB`);
