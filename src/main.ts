import './style.css';
import type { DataFile } from './types';
import { Analyzer, type Analysis, type ItemInput, type Settings, type LineResult, type VariantResult } from './analyze';
import { GOALS, type Goal } from './weights';
import { screenshotToLines } from './ocr/pipeline';
import { fileToRgba, recognize, setProgress, getWorker } from './ocr/browser';
import { parseLines, type ParsedLine } from './parse';
import type { ModMatch } from './tiers';
import { CraftPage } from './craft/page';
import { iconImg } from './icons';
import { installBasePicker } from './basepicker';
import { FilterPage } from './filter/page';
import type { FilterData } from './filter/defaults';

// ---------- state
const LS = 'poe2tier.settings.v1';
const defaults: Settings = {
  runePct: 18,
  quality: 20,
  goal: 'survive',
  league: 'Conquerors of Wraeclast',
  host: 'ru',
  minFactor: 0.9,
};
function loadSettings(): Settings {
  try {
    const s = JSON.parse(localStorage.getItem(LS) ?? '{}');
    return { ...defaults, ...s, baseId: undefined };
  } catch {
    return { ...defaults };
  }
}
function saveSettings() {
  try {
    const { baseId: _b, ...rest } = settings;
    localStorage.setItem(LS, JSON.stringify(rest));
  } catch {
    /* private mode */
  }
}

let data: DataFile | null = null;
let an: Analyzer | null = null;
let settings = loadSettings();
let item: ItemInput | null = null;
let ocrLines: ParsedLine[] = [];
let analysis: Analysis | null = null;
let status: { text: string; p: number; busy: boolean; error?: string } = { text: '', p: 0, busy: false };
let preview: string | null = null;
let timing = '';

const app = document.getElementById('app')!;

// ---------- pages: "Тир по скриншоту" (#) and "Крафт" (#craft)
const nav = document.createElement('nav');
nav.className = 'nav';
nav.innerHTML = '<a href="#" data-page="tier">Тир по скриншоту</a><a href="#craft" data-page="craft">Крафт</a><a href="#filter" data-page="filter">Фильтр лута</a>';
const craftRoot = document.createElement('div');
craftRoot.id = 'craft';
craftRoot.className = 'page';
const filterRoot = document.createElement('div');
filterRoot.id = 'filter';
filterRoot.className = 'page';
const footer = document.createElement('footer');
app.before(nav);
app.after(craftRoot);
craftRoot.after(filterRoot);
filterRoot.after(footer);
const filterPage = new FilterPage(filterRoot);
let filterData: FilterData | null = null;
let craftPending = false;
const craft = new CraftPage(craftRoot, () => {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = 'image/*';
  inp.onchange = () => {
    if (inp.files?.[0]) toCraftFromImage(inp.files[0]);
  };
  inp.click();
});
installBasePicker(() => data);
const isCraft = () => location.hash === '#craft';
const pageName = () => (location.hash === '#craft' ? 'craft' : location.hash === '#filter' ? 'filter' : 'tier');
function route() {
  const p = pageName();
  app.hidden = p !== 'tier';
  craftRoot.hidden = p !== 'craft';
  filterRoot.hidden = p !== 'filter';
  nav.querySelectorAll('a').forEach((a) => a.classList.toggle('on', a.dataset.page === p));
}
window.addEventListener('hashchange', route);
route();
function toCraftFromImage(f: Blob) {
  craftPending = true;
  craft.setStatus('Распознавание скриншота…');
  handleImage(f);
}
function renderFooter() {
  footer.innerHTML = `
    <p>Сайт не связан с Grinding Gear Games. Path of Exile — товарный знак Grinding Gear Games.</p>
    <p>Данные: <a href="https://github.com/repoe-fork/poe2" target="_blank" rel="noopener">repoe-fork/poe2</a> (MIT) · словарь свойств и ID трейда: <a href="https://github.com/Kvan7/Exiled-Exchange-2" target="_blank" rel="noopener">Exiled Exchange 2</a> (MIT, Alexander Drozdov, Kvan7 и авторы) · иконки предметов: © Grinding Gear Games, файлы из repoe-fork · цены: <a href="https://poe.ninja/poe2/economy" target="_blank" rel="noopener">poe.ninja</a>${filterData ? ` (лига ${esc(filterData.league)}, ${new Date(filterData.built).toLocaleDateString('ru-RU')})` : ''} · цены уникальных: <a href="https://poe2scout.com" target="_blank" rel="noopener">poe2scout</a> · звуки фильтра: <a href="https://github.com/NeverSinkDev/NeverSink-Filter-for-PoE2" target="_blank" rel="noopener">NeverSink</a> (MIT) · OCR: <a href="https://github.com/naptha/tesseract.js" target="_blank" rel="noopener">tesseract.js</a> (Apache-2.0).
    ${data ? `Данные собраны ${new Date(data.built).toLocaleString('ru-RU')}.` : ''}</p>
    <p>Цены здесь не показываются: сайт только строит ссылку, а поиск открываете вы сами. Шансы на странице «Крафт» — оценка: настоящие веса выпадения свойств PoE2 не опубликованы.</p>`;
}
renderFooter();
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const fmtNum = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

// ---------- data
async function loadData() {
  const embedded = (window as unknown as { __POE2_DATA?: DataFile }).__POE2_DATA;
  if (embedded) {
    data = embedded;
    an = new Analyzer(data);
    return;
  }
  const r = await fetch(import.meta.env.BASE_URL + 'data/poe2-ru.json');
  if (!r.ok) throw new Error('Не удалось загрузить данные: ' + r.status);
  data = (await r.json()) as DataFile;
  an = new Analyzer(data);
}

async function loadFilterData(): Promise<FilterData> {
  const embedded = (window as unknown as { __POE2_FILTER?: FilterData }).__POE2_FILTER;
  if (embedded) return embedded;
  const r = await fetch(import.meta.env.BASE_URL + 'data/filter-ru.json');
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

// ---------- screenshot flow
async function handleImage(blob: Blob) {
  if (!an) return;
  if (preview) URL.revokeObjectURL(preview);
  preview = URL.createObjectURL(blob);
  status = { text: 'Подготовка картинки', p: 0, busy: true };
  render();
  try {
    const t0 = performance.now();
    const img = await fileToRgba(blob);
    await getWorker();
    const t1 = performance.now();
    status = { text: 'Распознавание текста', p: 0, busy: true };
    render();
    const { lines, timing: tm } = await screenshotToLines(img, recognize);
    const parsed = parseLines(an, lines);
    ocrLines = parsed.lines;
    item = parsed.item;
    settings.baseId = undefined;
    const t2 = performance.now();
    timing = `распознано за ${((t2 - t1) / 1000).toFixed(1)} с (OCR ${(tm.ocr / 1000).toFixed(1)} с, строк ${tm.segments})` + (t1 - t0 > 1500 ? `, загрузка распознавателя ${((t1 - t0) / 1000).toFixed(1)} с` : '');
    status = { text: '', p: 1, busy: false };
    if (!item.props.length && !item.variants.length) {
      status.error = 'Свойства не распознаны. Введите их вручную ниже или попробуйте скриншот крупнее.';
    }
  } catch (e) {
    console.error(e);
    status = { text: '', p: 0, busy: false, error: 'Ошибка распознавания: ' + (e as Error).message };
  }
  recompute();
  if (craftPending) {
    craftPending = false;
    if (analysis?.base) {
      craft.setStatus('');
      craft.importAnalysis(analysis);
    } else craft.setStatus(status.error ?? 'База предмета не распознана — откройте «Тир по скриншоту», поправьте и нажмите «Открыть в крафте».');
  }
}

setProgress((text, p) => {
  if (!status.busy) return;
  status = { ...status, text, p };
  if (craftPending) craft.setStatus(`${text} ${Math.round(p * 100)}%`);
  const bar = document.querySelector<HTMLElement>('.progress i');
  const lbl = document.querySelector<HTMLElement>('.progress span');
  if (bar) bar.style.width = `${Math.round(p * 100)}%`;
  if (lbl) lbl.textContent = text;
});

function recompute() {
  analysis = item && an ? an.analyze(item, settings) : null;
  render();
}

// ---------- rendering helpers
/** Split a line into text and number inputs. key = "p:3" / "v:1:0". */
function editable(text: string, key: string, flagged: boolean): string {
  const parts: string[] = [];
  let i = 0;
  let n = 0;
  const re = /\d+(?:[.,]\d+)?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    parts.push(esc(text.slice(i, m.index)));
    parts.push(
      `<input class="num${flagged ? ' flag' : ''}" inputmode="decimal" data-key="${key}" data-n="${n++}" value="${m[0]}" style="width:${Math.max(2, m[0].length) + 0.5}ch" aria-label="число">`,
    );
    i = m.index + m[0].length;
  }
  parts.push(esc(text.slice(i)));
  return `<span class="line-text">${parts.join('')}</span>`;
}

const tierText = (m: ModMatch) => `T${m.info.tier} из ${m.info.total}`;
const rangeText = (m: ModMatch) => m.mod.st.map(([, a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(' и ');
const kindText = (m: ModMatch) => (m.mod.d ? 'очернённое' : m.mod.t === 'p' ? 'префикс' : 'суффикс');

function tierBadge(m: ModMatch | undefined, inRange = true): string {
  if (!m) return '';
  const cls = m.info.tier === 1 ? 't1' : m.info.tier <= Math.ceil(m.info.total / 3) ? 'thi' : '';
  return `<span class="tier ${cls}${inRange ? '' : ' bad'}" title="${esc(m.mod.id)}">${tierText(m)}</span>
    <span class="meta">${rangeText(m)} · ур. ${m.mod.lvl} · ${kindText(m)}</span>`;
}

function lineStatus(l: LineResult): string {
  if (!l.match) return `<span class="warn">не распознано</span>`;
  const o = l.options;
  if (!o.length && !l.hybrids.length) return `<span class="warn">нет такого свойства у этой базы</span>`;
  let s = '';
  if (o.length) {
    if (!o[0].inRange) s += `<span class="warn">число не попадает ни в один тир — проверьте</span> `;
    else s += o.map((m) => `<span class="opt">${tierBadge(m)}</span>`).join('<span class="or">или</span>');
  }
  if (l.hybrids.length) {
    const seen = new Set<string>();
    const hy = l.hybrids.filter((h) => !seen.has(h.match.mod.id) && seen.add(h.match.mod.id));
    s += `<details class="hyb"><summary>${o.length ? 'или часть гибрида' : 'гибрид'} (${hy.length})</summary>${hy
      .map((h) => `<div>${tierText(h.match)} · ${rangeText(h.match)} · ур. ${h.match.mod.lvl} — вместе со строкой «${esc(analysis!.props[h.partner].text)}»</div>`)
      .join('')}</details>`;
  }
  return s;
}

function defText(d: { ar: number; ev: number; es: number }): string {
  const p: string[] = [];
  if (d.ar) p.push(`Броня <b>${d.ar}</b>`);
  if (d.ev) p.push(`Уклонение <b>${d.ev}</b>`);
  if (d.es) p.push(`Энергощит <b>${d.es}</b>`);
  return p.join(' · ');
}

function variantCard(v: VariantResult, i: number): string {
  const a = analysis!;
  const isTier = a.bestTier === i;
  const isUse = a.bestUse === i;
  const b = v.best;
  const lines = v.lines
    .map((l, k) => `<div class="vline">${editable(l.text, `v:${i}:${k}`, l.suspicious || !l.match)}</div>`)
    .join('');
  let body = '';
  if (!v.lines.every((l) => l.match)) body = `<p class="warn">Строка не распознана — исправьте текст или введите вручную.</p>`;
  else if (!b) body = `<p class="warn">Такого свойства нет у этой базы.</p>`;
  else {
    body = `<div class="vtier">${tierBadge(b, b.inRange)}</div>`;
    if (!b.inRange) body += `<p class="warn">Число не попадает ни в один тир — проверьте.</p>`;
    if (v.options.length > 1)
      body += `<p class="alt">Также подходит: ${v.options.slice(1).map((m) => `${tierText(m)} (${kindText(m)}, ${rangeText(m)})`).join('; ')}</p>`;
    body += `<p class="def">${defText(v.defences)}</p>`;
  }
  const links = v.trade
    ? `<div class="links"><a class="btn" href="${esc(v.trade)}" target="_blank" rel="noopener">Открыть на трейде</a><a class="btn ghost" href="${esc(v.tradeWide!)}" target="_blank" rel="noopener">Искать шире</a></div>`
    : '';
  const badges = [isTier ? '<span class="badge gold">выше тиром</span>' : '', isUse ? '<span class="badge green">полезнее</span>' : ''].join('');
  return `<article class="card${isTier ? ' best' : ''}${isUse ? ' use' : ''}">
    <header><span class="vnum">Вариант ${i + 1}</span>${badges}<button class="x" data-del-variant="${i}" title="Убрать вариант" aria-label="Убрать вариант">×</button></header>
    ${lines}${body}${links}</article>`;
}

function settingsBar(): string {
  const runes = data?.runes ?? [];
  const runeOpts = [`<option value="0"${settings.runePct === 0 ? ' selected' : ''}>без руны</option>`]
    .concat(runes.map((r) => `<option value="${r.pct}"${settings.runePct === r.pct ? ' selected' : ''}>${esc(r.ru)} (+${r.pct}%)</option>`))
    .join('');
  const goals = (Object.keys(GOALS) as Goal[]).map((g) => `<option value="${g}"${settings.goal === g ? ' selected' : ''}>${GOALS[g]}</option>`).join('');
  return `<section class="settings">
    <label>Руна <select id="s-rune">${runeOpts}</select></label>
    <label>Качество <span class="qwrap"><input id="s-quality" type="number" min="0" max="20" value="${settings.quality}">%</span></label>
    <label>Цель билда <select id="s-goal">${goals}</select></label>
    <label>Лига <input id="s-league" value="${esc(settings.league)}"></label>
    <label>Трейд <select id="s-host"><option value="ru"${settings.host === 'ru' ? ' selected' : ''}>ru.pathofexile.com</option><option value="www"${settings.host === 'www' ? ' selected' : ''}>www.pathofexile.com</option></select></label>
    <label class="slider">Минимумы в поиске: <b id="s-min-v">${Math.round(settings.minFactor * 100)}%</b><input id="s-min" type="range" min="50" max="100" step="5" value="${Math.round(settings.minFactor * 100)}"></label>
  </section>`;
}

function baseBlock(): string {
  const a = analysis!;
  const opts = a.baseCandidates;
  const cur = a.base;
  let sel = '';
  if (opts.length > 1) {
    sel = `<label class="basepick">Подходит несколько баз, выберите: <select id="s-base">${opts
      .map((b) => `<option value="${esc(b.id)}"${cur?.id === b.id ? ' selected' : ''}>${esc(b.ru)} (${b.ar ? 'броня ' + b.ar : ''}${b.ev ? ' уклонение ' + b.ev : ''}${b.es ? ' ЭЩ ' + b.es : ''})</option>`)
      .join('')}</select></label>`;
  }
  const name = cur ? `${esc(cur.ru)} <span class="en">${esc(cur.en)}</span>` : '<span class="warn">база не найдена</span>';
  const base = cur ? defText({ ar: cur.ar, ev: cur.ev, es: cur.es }).replace(/<\/?b>/g, '') : '';
  const shownNow = cur ? defText(a.current) : '';
  return `<div class="base">
    <div class="base-head">${iconImg(cur)}<h2>${name}</h2></div>
    ${cur ? `<p class="sub">База: ${base}. Сейчас на предмете: ${shownNow}${item!.quality ? `, качество ${item!.quality}%` : ''}.</p>` : ''}
    ${sel}
    ${cur ? '<button class="btn ghost" id="b-tocraft">Открыть в крафте</button>' : ''}
    <label class="basename">Название базы <input id="s-basename" data-basepick autocomplete="off" placeholder="например, Шлем гладиатора" value="${esc(item?.baseName ?? '')}"></label>
  </div>`;
}

function verdict(): string {
  const a = analysis!;
  if (a.bestTier === undefined) return '';
  return `<section class="verdict">
    <div><h3>Выше тиром</h3><p>${esc(a.explainTier ?? '')}</p></div>
    <div><h3>Полезнее для билда: ${GOALS[settings.goal]}</h3><p>${esc(a.explainUse ?? '')}</p>
    <p class="note">Это оценка по весам из файла настроек, а не факт из игры.</p></div>
  </section>`;
}

function manualAdd(): string {
  return `<form class="manual" id="f-add">
    <input id="add-text" list="dl-stats" placeholder="Добавить строку вручную: +96 к максимуму здоровья" autocomplete="off">
    <select id="add-where"><option value="prop">в свойства предмета</option><option value="new">новый вариант Колодца</option>${(item?.variants ?? [])
      .map((_, i) => `<option value="v${i}">в вариант ${i + 1} (гибрид)</option>`)
      .join('')}</select>
    <button class="btn">Добавить</button>
  </form>`;
}

function results(): string {
  if (!item || !analysis) return '';
  const a = analysis;
  const props = a.props
    .map(
      (l, i) => `<li class="${l.suspicious || !l.match ? 'flagged' : ''}">${editable(l.text, `p:${i}`, l.suspicious || !l.match)}
      <button class="x" data-del-prop="${i}" title="Убрать строку" aria-label="Убрать строку">×</button>
      <div class="st">${lineStatus(l)}</div></li>`,
    )
    .join('');
  const variants = a.variants.map(variantCard).join('');
  return `<section class="result">
    ${baseBlock()}
    <h3>Свойства предмета</h3>
    <ul class="props">${props || '<li class="empty">Свойства не найдены</li>'}</ul>
    <h3>Варианты Колодца душ <span class="hint">с качеством ${Math.max(item.quality, settings.quality)}% и ${item.hasRune ? 'имеющейся руной' : settings.runePct ? `руной +${settings.runePct}%` : 'без руны'}</span></h3>
    <div class="cards">${variants || '<p class="empty">Варианты не найдены. Добавьте их вручную.</p>'}</div>
    ${verdict()}
    ${manualAdd()}
    ${ocrLines.length ? `<details class="raw"><summary>Что прочитал OCR (${ocrLines.length} строк${timing ? ', ' + timing : ''})</summary><ol>${ocrLines
      .map((l) => `<li class="r-${l.role}"><code>${l.kind}</code> <code>${l.role}</code> ${esc(l.text)}</li>`)
      .join('')}</ol></details>` : ''}
  </section>`;
}

function datalists(): string {
  if (!data) return '';
  return '<datalist id="dl-stats"></datalist>';
}

let datalistHtml = '';
function render() {
  const active = document.activeElement as HTMLInputElement | null;
  const focusKey = active?.dataset?.key ? `${active.dataset.key}|${active.dataset.n}` : active?.id;
  const selStart = active && 'selectionStart' in active ? active.selectionStart : null;

  const prog = status.busy
    ? `<div class="progress" role="status"><span>${esc(status.text)}</span><i style="width:${Math.round(status.p * 100)}%"></i></div>`
    : '';
  app.innerHTML = `
  <header class="top"><h1>Тир по скриншоту <small>Path of Exile 2</small></h1>
    <p>Вставьте скриншот предмета с открытым Колодцем душ: тиры свойств, лучший вариант, броня с 20% качества и руной, ссылка на трейд. Картинка не покидает ваш браузер.</p></header>
  <label class="drop${status.busy ? ' busy' : ''}" id="drop" tabindex="0">
    <input type="file" id="file" accept="image/*" hidden>
    ${preview ? `<img src="${preview}" alt="скриншот">` : ''}
    <span class="drop-text"><b>Вставьте скриншот (Ctrl+V)</b><br>или перетащите файл, или нажмите, чтобы выбрать</span>
  </label>
  ${prog}
  ${status.error ? `<p class="error">${esc(status.error)}</p>` : ''}
  ${settingsBar()}
  ${item ? results() : data ? `<section class="result"><p class="empty">Нет скриншота? Можно ввести свойства вручную.</p><button class="btn" id="b-manual">Ввести вручную</button></section>` : '<p class="empty">Загрузка данных…</p>'}
  ${datalistHtml || (datalistHtml = datalists())}`;

  if (focusKey) {
    const el = focusKey.includes('|')
      ? app.querySelector<HTMLInputElement>(`[data-key="${focusKey.split('|')[0]}"][data-n="${focusKey.split('|')[1]}"]`)
      : document.getElementById(focusKey);
    if (el) {
      (el as HTMLInputElement).focus();
      try {
        if (selStart !== null) (el as HTMLInputElement).setSelectionRange(selStart, selStart);
      } catch {
        /* not a text input */
      }
    }
  }
}

// ---------- events
function setLineNumber(key: string, n: number, value: string) {
  if (!item) return;
  const parts = key.split(':');
  const get = () => (parts[0] === 'p' ? item!.props[+parts[1]] : item!.variants[+parts[1]][+parts[2]]);
  const set = (t: string) => {
    if (parts[0] === 'p') item!.props[+parts[1]] = t;
    else item!.variants[+parts[1]][+parts[2]] = t;
  };
  let k = 0;
  const v = value.replace(/[^\d.,]/g, '') || '0';
  set(get().replace(/\d+(?:[.,]\d+)?/g, (m) => (k++ === n ? v : m)));
}

let debounce: number | undefined;
app.addEventListener('input', (e) => {
  const t = e.target as HTMLInputElement;
  if (t.classList.contains('num')) {
    setLineNumber(t.dataset.key!, +t.dataset.n!, t.value);
    clearTimeout(debounce);
    debounce = window.setTimeout(recompute, 120);
    return;
  }
  if (t.id === 's-min') {
    settings.minFactor = +t.value / 100;
    document.getElementById('s-min-v')!.textContent = `${t.value}%`;
    saveSettings();
    clearTimeout(debounce);
    debounce = window.setTimeout(recompute, 150);
  }
  if (t.id === 'add-text' && an) {
    const dl = document.getElementById('dl-stats')!;
    dl.innerHTML = an.matcher
      .suggest(t.value)
      .map((s) => `<option value="${esc(s.replace(/#/g, '0'))}">`)
      .join('');
  }
});

app.addEventListener('change', (e) => {
  const t = e.target as HTMLInputElement;
  switch (t.id) {
    case 'file':
      if (t.files?.[0]) handleImage(t.files[0]);
      return;
    case 's-rune':
      settings.runePct = +t.value;
      break;
    case 's-quality':
      settings.quality = Math.max(0, Math.min(20, +t.value || 0));
      break;
    case 's-goal':
      settings.goal = t.value as Goal;
      break;
    case 's-league':
      settings.league = t.value.trim() || defaults.league;
      break;
    case 's-host':
      settings.host = t.value as Settings['host'];
      break;
    case 's-base':
      settings.baseId = t.value;
      break;
    case 's-basename':
      if (item) {
        item.baseName = t.value.trim() || undefined;
        settings.baseId = undefined;
      }
      break;
    default:
      return;
  }
  saveSettings();
  recompute();
});

app.addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  if (t.dataset.delProp !== undefined && item) {
    item.props.splice(+t.dataset.delProp, 1);
    recompute();
  } else if (t.dataset.delVariant !== undefined && item) {
    item.variants.splice(+t.dataset.delVariant, 1);
    recompute();
  } else if (t.id === 'b-tocraft' && analysis) {
    craft.importAnalysis(analysis);
    location.hash = '#craft';
  } else if (t.id === 'b-manual') {
    item = { shown: {}, quality: 0, req: {}, props: [], variants: [] };
    ocrLines = [];
    recompute();
  }
});

app.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!item) return;
  const text = (document.getElementById('add-text') as HTMLInputElement).value.trim();
  const where = (document.getElementById('add-where') as HTMLSelectElement).value;
  if (!text) return;
  if (where === 'prop') item.props.push(text);
  else if (where === 'new') item.variants.push([text]);
  else item.variants[+where.slice(1)]?.push(text);
  recompute();
  document.getElementById('add-text')?.focus();
});

document.addEventListener('paste', (e) => {
  const f = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'))?.getAsFile();
  if (f) {
    e.preventDefault();
    if (isCraft()) toCraftFromImage(f);
    else handleImage(f);
  }
});
craftRoot.addEventListener('dragover', (e) => e.preventDefault());
craftRoot.addEventListener('drop', (e) => {
  e.preventDefault();
  const f = [...(e.dataTransfer?.files ?? [])].find((x) => x.type.startsWith('image/'));
  if (f) toCraftFromImage(f);
});
app.addEventListener('dragover', (e) => {
  e.preventDefault();
  document.getElementById('drop')?.classList.add('over');
});
app.addEventListener('dragleave', () => document.getElementById('drop')?.classList.remove('over'));
app.addEventListener('drop', (e) => {
  e.preventDefault();
  const f = [...(e.dataTransfer?.files ?? [])].find((x) => x.type.startsWith('image/'));
  if (f) handleImage(f);
});

render();
loadData()
  .then(() => {
    datalistHtml = '';
    render();
    renderFooter();
    craft.setData(data!);
    loadFilterData()
      .then((fd) => {
        filterData = fd;
        filterPage.setData(fd, data!);
        craft.setPrices(fd.curChaos);
        renderFooter();
      })
      .catch((e) => {
        filterRoot.innerHTML = `<p class="error">Не удалось загрузить данные фильтра: ${esc((e as Error).message)}</p>`;
      });
    // warm the recogniser in the background so the first screenshot is faster
    getWorker().catch(() => {});
  })
  .catch((e) => {
    status = { text: '', p: 0, busy: false, error: (e as Error).message };
    render();
  });

// test hook for Playwright
(window as unknown as { __poe2tier: unknown }).__poe2tier = { get analysis() { return analysis; }, get item() { return item; }, craft, filterPage };
