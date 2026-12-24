// "Фильтр лута" page: strictness presets, rule editor (show/hide, colours, size, sound, minimap icon, beam),
// moving priced items between tiers, label preview, item probe, import/export of .filter files.
import {
  toFilterText, parseFilter, matchItem, condLine, ICON_COLOURS, ICON_SHAPES, COLOUR_RU, SHAPE_RU, COLOUR_CSS,
  type Rule, type Style, type RGBA, type ProbeItem, type Colour, type Shape,
} from './model';
import { defaultRules, STRICTNESS, TIERS, UNIQUE_MIN, UNIQUE_TOP, type FilterData, type FilterItem, type UniqueBase } from './defaults';
import type { DataFile } from '../types';
import { NS_SOUNDS, playSound, soundBase } from './sounds';
import { makeZip } from './zip';

const LS = 'poe2tier.filter.v5';
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function fmtChaos(c: number | undefined): string {
  if (c === undefined) return '';
  const v = c >= 100 ? Math.round(c).toLocaleString('ru-RU') : c >= 1 ? c.toFixed(1).replace('.', ',') : c >= 0.01 ? c.toFixed(2).replace('.', ',') : '<0,01';
  return `≈${v} хаос.`;
}

const hex = (c: RGBA | undefined, d = '#000000') => (c ? '#' + c.slice(0, 3).map((x) => x.toString(16).padStart(2, '0')).join('') : d);
const fromHex = (h: string, a: number): RGBA => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), a];
const css = (c: RGBA | undefined) => (c ? `rgba(${c[0]},${c[1]},${c[2]},${(c[3] / 255).toFixed(2)})` : 'transparent');

const COND_RU: Record<string, string> = {
  Class: 'класс', BaseType: 'база', Rarity: 'редкость', ItemLevel: 'ур. предмета', AreaLevel: 'ур. области', StackSize: 'в стопке',
  Quality: 'качество', WaystoneTier: 'тир камня', Sockets: 'гнёзда', Corrupted: 'осквернён', Identified: 'опознан',
};
const RARITY_RU: Record<string, string> = { Normal: 'обычный', Magic: 'магический', Rare: 'редкий', Unique: 'уникальный' };

interface Saved { strict: number; rules: Rule[]; custom: boolean; source: 'preset' | 'import' }

export class FilterPage {
  private fd: FilterData | null = null;
  private data: DataFile | null = null;
  private strict = 2;
  private rules: Rule[] = [];
  private custom = false;
  private source: Saved['source'] = 'preset';
  private items = new Map<string, FilterItem & { group: string }>();
  private uBases = new Map<string, UniqueBase>();
  private uSearch = '';
  private probe: ProbeItem = { base: '', rarity: 'Rare', ilvl: 82, area: 80, stack: 1, quality: 0 };
  private probeLabel = '';
  private search = '';
  private open = new Set<string>();
  private msg = '';
  private timer: number | undefined;

  constructor(private root: HTMLElement) {
    root.addEventListener('click', (e) => this.onClick(e));
    root.addEventListener('change', (e) => this.onChange(e));
    root.addEventListener('input', (e) => this.onInput(e));
  }

  setData(fd: FilterData, data: DataFile) {
    this.fd = fd;
    this.data = data;
    for (const g of fd.groups) for (const it of g.items) this.items.set(it.en, { ...it, group: g.ru });
    for (const b of fd.uniqueBases ?? []) this.uBases.set(b.base, b);
    let saved: Saved | null = null;
    try {
      saved = JSON.parse(localStorage.getItem(LS) ?? 'null');
    } catch {
      /* storage unavailable */
    }
    if (saved?.rules?.length) {
      this.strict = saved.strict;
      this.rules = saved.rules;
      this.custom = saved.custom;
      this.source = saved.source ?? 'preset';
    } else this.rules = defaultRules(fd, this.strict);
    this.render();
  }

  get state() {
    return { rules: this.rules, strict: this.strict };
  }

  private save() {
    try {
      localStorage.setItem(LS, JSON.stringify({ strict: this.strict, rules: this.rules, custom: this.custom, source: this.source } satisfies Saved));
    } catch {
      this.msg = 'Не удалось сохранить настройки в браузере (место в хранилище закончилось или оно отключено).';
    }
  }

  private edited() {
    this.custom = true;
    this.save();
  }

  // ------------------------------------------------------------ text

  private itemRu(en: string): string {
    return this.items.get(en)?.ru ?? this.data?.bases.find((b) => b.en === en)?.ru ?? en;
  }

  private condText(c: { key: string; op?: string; vals: string[] }): string {
    const k = COND_RU[c.key] ?? c.key;
    if (c.key === 'BaseType') return `${k}: ${c.vals.length} шт.`;
    const vals = c.vals.map((v) => (c.key === 'Class' ? this.fd?.classes[v] ?? v : c.key === 'Rarity' ? RARITY_RU[v] ?? v : v));
    return `${k} ${c.op && c.op !== '==' && c.op !== '=' ? c.op + ' ' : ''}${vals.join(', ')}`;
  }

  private header(): string[] {
    const fd = this.fd!;
    return [
      'Фильтр лута для Path of Exile 2 — собран на странице «Фильтр лута»',
      `Строгость: ${STRICTNESS[this.strict]}${this.custom ? ' (с вашими правками)' : ''}`,
      `Цены: poe.ninja, лига ${fd.league}, ${new Date(fd.built).toLocaleDateString('ru-RU')}`,
      'Сайт не связан с Grinding Gear Games.',
    ];
  }

  // ------------------------------------------------------------ render

  render() {
    const fd = this.fd;
    if (!fd) {
      this.root.innerHTML = '<p class="empty">Загрузка данных…</p>';
      return;
    }
    const focus = (document.activeElement as HTMLElement | null)?.id;
    const cats: string[] = [];
    for (const r of this.rules) if (!cats.includes(r.cat)) cats.push(r.cat);
    this.root.innerHTML = `
      <header class="top"><h1>Фильтр лута <small>редактор фильтра PoE2 на русском</small></h1>
      <p>Выберите строгость, при желании поправьте правила и цвета, скачайте файл и положите его в папку игры. Цены — с poe.ninja, лига «${esc(fd.league)}»: 1 божественная = ${fd.rates.chaos.toFixed(1).replace('.', ',')} хаоса.</p></header>
      <section class="panel fl-bar">
        <label>Строгость<select id="fl-strict">${STRICTNESS.map((s, i) => `<option value="${i}" ${i === this.strict ? 'selected' : ''}>${i}. ${s}</option>`).join('')}</select></label>
        <button class="btn" id="fl-zip" title="архив: фильтр и звуки NeverSink — распакуйте в папку фильтров игры">Скачать фильтр + звуки (zip)</button>
        <button class="btn ghost" id="fl-download">Только .filter</button>
        <label class="btn ghost fl-import">Загрузить свой .filter<input type="file" id="fl-file" accept=".filter,.txt" hidden></label>
        <button class="btn ghost" id="fl-reset">Сбросить к пресету</button>
        ${this.msg ? `<p class="meta fl-msg">${esc(this.msg)}</p>` : ''}
        <details class="raw"><summary>Как установить</summary><ol>
          <li>Нажмите «Скачать фильтр + звуки (zip)» и распакуйте архив (фильтр и mp3-файлы должны лежать рядом).</li>
          <li>Положите файлы в папку <code>Документы\\My Games\\Path of Exile 2</code> (точное место открывает кнопка папки в настройках фильтров игры; не в подпапку <code>onlinefilters</code>).</li>
          <li>В игре: Esc → Настройки → Игра → Фильтр предметов → выберите файл.</li>
          <li>Названия предметов в файле — английские, как во всех популярных фильтрах; на странице показаны русские.</li>
        </ol></details>
        <details class="raw"><summary>Звуки NeverSink — прослушать</summary>
          <p class="meta">Звуки из фильтра NeverSink для PoE2 (лицензия MIT, © 2026 NeverSink, <a href="${soundBase()}LICENSE-NeverSink.txt" target="_blank" rel="noopener">текст лицензии</a>). Игровые звуки №1–16 хранятся внутри игры — прослушать их можно только в ней; если mp3 не положить рядом с фильтром, игра сыграет игровой звук правила.</p>
          <div class="fl-sounds">${NS_SOUNDS.map((x) => `<button class="btn small ghost" data-playfile="${x.file}">▶ ${esc(x.ru.replace('NeverSink: ', ''))}</button>`).join('')}</div>
        </details>
      </section>
      ${this.probeBlock()}
      ${cats.map((c) => this.catBlock(c)).join('')}`;
    if (focus) {
      const el = document.getElementById(focus) as HTMLInputElement | null;
      el?.focus();
      if (el && 'setSelectionRange' in el && el.type === 'text') el.setSelectionRange(el.value.length, el.value.length);
    }
  }

  /** Label as it would look on the ground (approximate). */
  private label(s: Style, text: string, hidden = false): string {
    const size = Math.round(10 + ((s.font ?? 32) - 18) * 0.42);
    const icon = s.icon ? `<span class="fl-mm" title="значок на миникарте: ${esc(SHAPE_RU[s.icon.shape] ?? s.icon.shape)}, ${esc(COLOUR_RU[s.icon.colour] ?? s.icon.colour)}" style="color:${COLOUR_CSS[s.icon.colour]}">${shapeSvg(s.icon.shape, 14 - s.icon.size * 3)}</span>` : '';
    const beam = s.beam ? `<span class="fl-beam" title="луч: ${esc(COLOUR_RU[s.beam.colour])}${s.beam.temp ? ', временный' : ''}" style="background:${COLOUR_CSS[s.beam.colour]}"></span>` : '';
    const nsName = s.custom ? NS_SOUNDS.find((x) => x.file === s.custom!.file)?.ru ?? s.custom.file : '';
    const sound = s.custom
      ? `<span class="fl-snd" title="${esc(nsName)}, громкость ${s.custom.vol}">♪</span>`
      : s.sound
        ? `<span class="fl-snd" title="звук игры ${s.sound.id}, громкость ${s.sound.vol}">♪${s.sound.id}</span>`
        : '';
    return `<span class="fl-label-wrap${hidden ? ' hid' : ''}">${beam}<span class="fl-label" style="font-size:${size}px;color:${css(s.text ?? [200, 200, 200, 255])};background:${css(s.bg ?? [0, 0, 0, 200])};border-color:${css(s.border)}">${esc(text)}</span>${icon}${sound}</span>`;
  }

  private probeBlock(): string {
    const p = this.probe;
    const q = this.search.trim().toLowerCase();
    let results = '';
    if (q.length >= 2) {
      const hits: { en: string; ru: string; ic?: string; cls?: string; chaos?: number }[] = [];
      for (const it of this.items.values()) if (it.ru.toLowerCase().includes(q) || it.en.toLowerCase().includes(q)) hits.push(it);
      const seen = new Set(hits.map((h) => h.en));
      for (const b of this.uBases.values())
        for (const u of b.uniques)
          if (u.ru.toLowerCase().includes(q) || u.en.toLowerCase().includes(q))
            hits.push({ en: `unique:${b.base}:${u.en}`, ru: `${u.ru} (${b.baseRu})`, ic: u.ic ?? b.ic, chaos: u.chaos });
      for (const b of this.data?.bases ?? [])
        if (!seen.has(b.en) && (b.ru.toLowerCase().includes(q) || b.en.toLowerCase().includes(q))) {
          seen.add(b.en);
          hits.push({ en: b.en, ru: b.ru, ic: b.ic, cls: this.equipClass(b.cls) });
        }
      results = `<div class="fl-hits">${hits
        .slice(0, 12)
        .map((h) => `<button class="fl-hit" data-probe="${esc(h.en)}">${this.icon(h.ic)}<span>${esc(h.ru)}${h.chaos !== undefined ? ` <small>${fmtChaos(h.chaos)}</small>` : ''}</span></button>`)
        .join('')}</div>`;
    }
    let out = '';
    if (p.base) {
      const m = matchItem(this.rules, p);
      const name = this.probeLabel || p.base;
      out = `<div class="fl-probe-res">
        ${this.label(m.style, name, !m.show)}
        <p>${m.show ? '<b class="ok-text">Показывается</b>' : '<b class="bad-text">Скрыт</b>'} — правило: <a href="#" data-goto="${m.rule?.id ?? ''}">${esc(m.rule ? `${m.rule.cat} → ${m.rule.title}` : 'ни одно (игра покажет по умолчанию)')}</a>
        ${p.rarity === 'Unique' && this.uBases.get(p.base) ? `<br><span class="meta">Уникальные на этой базе: ${esc(this.uBases.get(p.base)!.uniques.map((u) => `${u.ru} ${fmtChaos(u.chaos)}`).join(', '))}</span>` : ''}
        ${m.unknown.length ? `<br><span class="meta">Пропущены условия, которые предпросмотр не проверяет: ${esc(m.unknown.join(', '))}.</span>` : ''}</p>
      </div>`;
    }
    const isEquip = !this.items.has(p.base);
    return `<section class="panel"><h3>Проверить предмет</h3>
      <div class="cr-row"><label class="grow">Найти предмет<input id="fl-search" type="text" autocomplete="off" value="${esc(this.search)}" placeholder="например, сфера возвышения или шлем"></label></div>
      ${results}
      ${p.base ? `<div class="cr-row">
        ${isEquip ? `<label>Редкость<select id="fl-p-rarity">${['Normal', 'Magic', 'Rare', 'Unique'].map((r) => `<option value="${r}" ${p.rarity === r ? 'selected' : ''}>${RARITY_RU[r]}</option>`).join('')}</select></label>
        <label>Ур. предмета<input id="fl-p-ilvl" type="number" min="1" max="100" value="${p.ilvl}"></label>
        <label>Качество<input id="fl-p-q" type="number" min="0" max="30" value="${p.quality}"></label>` : ''}
        <label>Ур. области<input id="fl-p-area" type="number" min="1" max="100" value="${p.area}"></label>
        ${p.cls === 'Waystones' ? `<label>Тир камня<input id="fl-p-wt" type="number" min="1" max="16" value="${p.waystoneTier ?? 1}"></label>` : ''}
      </div>${out}` : ''}
    </section>`;
  }

  private equipClass(cls: string): string | undefined {
    // BaseRow.cls is the internal class id; filter uses the English class name
    const map: Record<string, string> = {
      Helmet: 'Helmets', 'Body Armour': 'Body Armours', Gloves: 'Gloves', Boots: 'Boots', Amulet: 'Amulets', Ring: 'Rings', Belt: 'Belts',
      TowerShield: 'Tower Shields', Targe: 'Targes', CrestShield: 'Crest Shields', Buckler: 'Bucklers', Focus: 'Foci', Quiver: 'Quivers',
      'One Hand Sword': 'One Hand Swords', 'Two Hand Sword': 'Two Hand Swords', 'One Hand Axe': 'One Hand Axes', 'Two Hand Axe': 'Two Hand Axes',
      'One Hand Mace': 'One Hand Maces', 'Two Hand Mace': 'Two Hand Maces', Bow: 'Bows', Crossbow: 'Crossbows', Wand: 'Wands', Staff: 'Staves',
      Warstaff: 'Quarterstaves', Sceptre: 'Sceptres', Spear: 'Spears', Flail: 'Flails', Claw: 'Claws', Dagger: 'Daggers', Talisman: 'Talismans',
    };
    return map[cls];
  }

  private icon(ic?: string): string {
    if (!ic) return '<span class="fl-noimg"></span>';
    const base = (window as unknown as { __POE2_ICON_BASE?: string }).__POE2_ICON_BASE ?? import.meta.env.BASE_URL + 'icons/';
    return `<img src="${base}${ic}.webp" alt="" loading="lazy" decoding="async" onerror="this.style.visibility='hidden'">`;
  }

  private catBlock(cat: string): string {
    const rules = this.rules.filter((r) => r.cat === cat);
    return `<section class="panel"><h3>${esc(cat)}</h3>${rules.map((r) => this.ruleCard(r)).join('')}</section>`;
  }

  private ruleCard(r: Rule): string {
    const bt = r.conds.find((c) => c.key === 'BaseType');
    const sample = r.utier ? this.uniqueSample(r) : bt?.vals[0] ? this.itemRu(bt.vals[0]) : r.title;
    const isOpen = this.open.has(r.id);
    const conds = r.conds.filter((c) => c.key !== 'BaseType' || !(r.tier || r.utier)).map((c) => this.condText(c));
    return `<div class="fl-rule${r.action === 'Hide' ? ' hidden-rule' : ''}" id="rule-${r.id}">
      <div class="fl-rule-h">
        <select data-act="${r.id}" class="fl-act ${r.action === 'Show' ? 'show' : 'hide'}"><option value="Show" ${r.action === 'Show' ? 'selected' : ''}>Показать</option><option value="Hide" ${r.action === 'Hide' ? 'selected' : ''}>Скрыть</option></select>
        <b class="fl-title">${esc(r.title)}</b>
        ${this.label(r.style, sample, r.action === 'Hide')}
        <button class="btn small ghost" data-toggle="${r.id}">${isOpen ? 'Свернуть' : 'Настроить'}</button>
      </div>
      <p class="meta fl-conds">${conds.length ? esc(conds.join(' · ')) : r.tier ? 'предметы из списка (откройте «Настроить»)' : 'без условий — ловит всё, что не поймали правила выше'}${r.tier && bt ? ` · предметов: ${bt.vals.length}` : ''}${r.utier ? ` · баз: ${this.uniqueBasesOf(r).length}` : ''}${r.cont ? ' · Continue' : ''}</p>
      ${isOpen ? this.ruleEditor(r) : ''}
    </div>`;
  }

  private ruleEditor(r: Rule): string {
    const s = r.style;
    const colourRow = (key: 'text' | 'border' | 'bg', title: string, defA: number) => {
      const c = s[key];
      return `<label class="fl-col">${title}<span><input type="checkbox" data-on="${r.id}:${key}" ${c ? 'checked' : ''}>
        <input type="color" data-col="${r.id}:${key}" value="${hex(c, key === 'text' ? '#c8c8c8' : '#000000')}" ${c ? '' : 'disabled'}>
        <input type="range" min="0" max="255" data-alpha="${r.id}:${key}" value="${c?.[3] ?? defA}" ${c ? '' : 'disabled'} title="прозрачность"></span></label>`;
    };
    const sel = (attr: string, list: readonly string[], cur: string | undefined, ru: Record<string, string>, none?: string) =>
      `<select data-${attr}="${r.id}">${none ? `<option value="">${none}</option>` : ''}${list.map((x) => `<option value="${x}" ${cur === x ? 'selected' : ''}>${esc(ru[x] ?? x)}</option>`).join('')}</select>`;
    const bt = r.conds.find((c) => c.key === 'BaseType');
    const items = r.tier && bt ? this.tierItems(r, bt.vals) : r.utier ? this.uniqueItems(r) : '';
    const rawConds = r.conds.filter((c) => !((r.tier || r.utier) && c.key === 'BaseType')).map(condLine).join('\n');
    return `<div class="fl-edit">
      <div class="fl-grid">
        <label>Размер шрифта: <b>${s.font ?? 32}</b><input type="range" min="1" max="45" data-font="${r.id}" value="${s.font ?? 32}"></label>
        ${colourRow('text', 'Текст', 255)}${colourRow('border', 'Рамка', 255)}${colourRow('bg', 'Фон', 240)}
        <label>Звук NeverSink<span class="fl-inline"><select data-csnd="${r.id}"><option value="">нет</option>${NS_SOUNDS.map((x) => `<option value="${x.file}" ${s.custom?.file === x.file ? 'selected' : ''}>${esc(x.ru.replace('NeverSink: ', ''))}</option>`).join('')}${s.custom && !NS_SOUNDS.some((x) => x.file === s.custom!.file) ? `<option value="${esc(s.custom.file)}" selected>${esc(s.custom.file)}</option>` : ''}</select>
          <button class="btn small ghost" data-play="${r.id}" ${s.custom ? '' : 'disabled'} title="прослушать">▶</button>
          <input type="range" min="0" max="300" data-cvol="${r.id}" value="${s.custom?.vol ?? 300}" ${s.custom ? '' : 'disabled'} title="громкость"></span></label>
        <label>Звук игры (запасной)<span class="fl-inline">${sel('snd', Array.from({ length: 16 }, (_, i) => String(i + 1)), s.sound ? String(s.sound.id) : undefined, {}, 'нет')}
          <input type="range" min="0" max="300" data-vol="${r.id}" value="${s.sound?.vol ?? 100}" ${s.sound ? '' : 'disabled'} title="громкость"></span>
          <small>прослушать можно только в игре</small></label>
        <label>Значок на миникарте<span class="fl-inline">
          <select data-isize="${r.id}"><option value="">нет</option>${['0', '1', '2'].map((x) => `<option value="${x}" ${s.icon && String(s.icon.size) === x ? 'selected' : ''}>${['крупный', 'средний', 'мелкий'][+x]}</option>`).join('')}</select>
          ${sel('icol', ICON_COLOURS, s.icon?.colour, COLOUR_RU)}${sel('ishape', ICON_SHAPES, s.icon?.shape, SHAPE_RU)}</span></label>
        <label>Луч<span class="fl-inline">${sel('beam', ICON_COLOURS, s.beam?.colour, COLOUR_RU, 'нет')}
          <span class="chk"><input type="checkbox" data-temp="${r.id}" ${s.beam?.temp ? 'checked' : ''} ${s.beam ? '' : 'disabled'}> временный</span></span></label>
      </div>
      <label class="fl-raw">Условия (строки фильтра, для опытных)<textarea data-conds="${r.id}" rows="${Math.max(2, rawConds.split('\n').length)}" spellcheck="false">${esc(rawConds)}</textarea></label>
      ${items}
    </div>`;
  }

  // ------------------------------------------------------------ uniques

  /** bases caught by a unique tier rule; the "low" rule gets every priced base not in top/mid */
  private uniqueBasesOf(r: Rule): UniqueBase[] {
    if (r.utier === 'low') {
      const taken = new Set(this.rules.filter((x) => x.utier && x.utier !== 'low').flatMap((x) => x.conds.find((c) => c.key === 'BaseType')?.vals ?? []));
      return [...this.uBases.values()].filter((b) => !taken.has(b.base));
    }
    const vals = r.conds.find((c) => c.key === 'BaseType')?.vals ?? [];
    return vals.map((v) => this.uBases.get(v) ?? { base: v, baseRu: this.itemRu(v), max: 0, uniques: [] });
  }

  private uniqueSample(r: Rule): string {
    const b = this.uniqueBasesOf(r)[0];
    return b?.uniques[0]?.ru ?? b?.baseRu ?? r.title;
  }

  private uniqueItems(r: Rule): string {
    const list = this.uniqueBasesOf(r).sort((a, b) => b.max - a.max);
    const names = { top: `от ${UNIQUE_TOP} х.`, mid: `от ${UNIQUE_MIN} х.`, low: 'дешёвые' };
    const opts = (cur: string) => (['top', 'mid', 'low'] as const).map((k) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${names[k]}</option>`).join('');
    const q = this.uSearch.toLowerCase();
    const shown = q
      ? list.filter((b) => b.baseRu.toLowerCase().includes(q) || b.base.toLowerCase().includes(q) || b.uniques.some((u) => u.ru.toLowerCase().includes(q) || u.en.toLowerCase().includes(q)))
      : list;
    return `<div class="fl-items">
      <p class="meta">Фильтр видит только базу предмета, а не какой именно уникальный выпал (неопознанные выглядят одинаково). Поэтому база показывается, если хотя бы один уникальный на ней стоит от ${UNIQUE_MIN} хаосов; ниже видно, какие уникальные на базе дорогие, а какие дешёвые. Цены: poe2scout.</p>
      <label class="fl-usearch">Найти уникальный или базу<input type="text" id="fl-usearch-${r.id}" data-usearch="${r.id}" value="${esc(this.uSearch)}" autocomplete="off"></label>
      <div class="fl-ubases">${shown
        .slice(0, 300)
        .map((b) => `<div class="fl-ubase">
          <div class="fl-ubase-h">${this.icon(b.ic)}<b>${esc(b.baseRu)}</b><small>${esc(b.base)}</small>
            <select data-umove="${r.id}" data-base="${esc(b.base)}" title="перенести базу">${opts(r.utier!)}</select></div>
          <ul>${
            b.uniques
              .map((u) => `<li class="${u.chaos >= UNIQUE_MIN ? 'dear' : 'cheap'}">${this.icon(u.ic)}<span>${esc(u.ru)}</span><b>${fmtChaos(u.chaos)}</b>${u.qty ? `<small title="сколько лотов учтено в цене">${u.qty} шт.</small>` : ''}</li>`)
              .join('') || '<li class="cheap">нет цены</li>'
          }</ul></div>`)
        .join('')}</div>${shown.length > 300 ? `<p class="meta">Показаны первые 300 из ${shown.length} — уточните поиск.</p>` : ''}
    </div>`;
  }

  private tierItems(r: Rule, vals: string[]): string {
    const groups = new Map<string, string[]>();
    for (const en of vals) {
      const g = this.items.get(en)?.group ?? 'Другое';
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g)!.push(en);
    }
    const opts = (cur: string) => TIERS.map((t) => `<option value="${t.key}" ${t.key === cur ? 'selected' : ''}>${t.key}</option>`).join('');
    return `<div class="fl-items">${[...groups]
      .map(([g, list]) => `<h4>${esc(g)} <span class="meta">${list.length}</span></h4><div class="fl-chips">${list
        .map((en) => {
          const it = this.items.get(en);
          return `<span class="fl-item" title="${esc(en)}">${this.icon(it?.ic)}<span>${esc(it?.ru ?? en)}<small>${fmtChaos(it?.chaos) || 'нет цены'}</small></span>
            <select data-move="${r.id}" data-en="${esc(en)}" title="перенести в другой тир">${opts(r.tier!)}</select></span>`;
        })
        .join('')}</div>`)
      .join('')}</div>`;
  }

  // ------------------------------------------------------------ events

  private rule(id: string) {
    return this.rules.find((r) => r.id === id);
  }

  private onClick(e: Event) {
    const t = (e.target as HTMLElement).closest<HTMLElement>('button, a[data-goto]');
    if (!t || !this.fd) return;
    if (t.id === 'fl-download') return this.download();
    if (t.id === 'fl-zip') return void this.downloadZip();
    if (t.dataset.playfile) return playSound(t.dataset.playfile, 300);
    if (t.dataset.play) {
      const c = this.rule(t.dataset.play)?.style.custom;
      if (c) playSound(c.file, c.vol);
      return;
    }
    if (t.id === 'fl-reset') {
      if (this.custom && !confirm('Сбросить все правки и вернуть стандартные правила?')) return;
      this.rules = defaultRules(this.fd, this.strict);
      this.custom = false;
      this.source = 'preset';
      this.msg = 'Правила сброшены к пресету.';
      this.save();
    } else if (t.dataset.toggle) {
      const id = t.dataset.toggle;
      this.open.has(id) ? this.open.delete(id) : this.open.add(id);
    } else if (t.dataset.probe?.startsWith('unique:')) {
      const [, base, name] = t.dataset.probe.split(':');
      const b = this.data?.bases.find((x) => x.en === base);
      const u = this.uBases.get(base)?.uniques.find((x) => x.en === name);
      this.probe = { ...this.probe, base, cls: b ? this.equipClass(b.cls) : undefined, rarity: 'Unique' };
      this.probeLabel = u?.ru ?? name;
      this.search = '';
    } else if (t.dataset.probe) {
      const en = t.dataset.probe;
      const it = this.items.get(en);
      const b = this.data?.bases.find((x) => x.en === en);
      this.probe = { ...this.probe, base: en, cls: it?.cls ?? (b ? this.equipClass(b.cls) : undefined), rarity: it ? 'Normal' : this.probe.rarity };
      this.probeLabel = it?.ru ?? b?.ru ?? en;
      this.search = '';
    } else if (t.dataset.goto !== undefined) {
      e.preventDefault();
      const id = t.dataset.goto;
      if (!id) return;
      this.open.add(id);
      this.render();
      document.getElementById(`rule-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    } else return;
    this.render();
  }

  private download() {
    const text = toFilterText(this.rules, this.header());
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `poe2-ru-${['soft', 'normal', 'semistrict', 'strict', 'verystrict', 'uber'][this.strict]}.filter`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /** .filter plus the NeverSink sounds it uses and their licence, as one zip */
  private async downloadZip() {
    const text = toFilterText(this.rules, this.header());
    const name = `poe2-ru-${['soft', 'normal', 'semistrict', 'strict', 'verystrict', 'uber'][this.strict]}`;
    const used = new Set(this.rules.map((r) => r.style.custom?.file).filter((f): f is string => !!f && NS_SOUNDS.some((x) => x.file === f)));
    const files: { name: string; data: Uint8Array }[] = [{ name: `${name}.filter`, data: new TextEncoder().encode(text) }];
    try {
      for (const f of [...used, 'LICENSE-NeverSink.txt']) {
        const r = await fetch(soundBase() + encodeURIComponent(f));
        if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`);
        files.push({ name: f, data: new Uint8Array(await r.arrayBuffer()) });
      }
    } catch (e) {
      this.msg = `Не удалось скачать звуки (${(e as Error).message}). Скачан только фильтр — игра будет играть запасные игровые звуки.`;
      this.render();
      return this.download();
    }
    const blob = new Blob([makeZip(files)], { type: 'application/zip' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${name}.zip`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  private setColour(r: Rule, key: 'text' | 'border' | 'bg', hexv?: string, alpha?: number) {
    const cur = r.style[key];
    r.style[key] = fromHex(hexv ?? hex(cur, '#000000'), alpha ?? cur?.[3] ?? 255);
  }

  private onChange(e: Event) {
    const t = e.target as HTMLInputElement;
    if (!this.fd) return;
    const ds = t.dataset;
    const id = ds.act ?? ds.font ?? ds.snd ?? ds.csnd ?? ds.cvol ?? ds.vol ?? ds.isize ?? ds.icol ?? ds.ishape ?? ds.beam ?? ds.temp ?? ds.conds ?? ds.move ?? ds.umove ?? (ds.on ?? ds.col ?? ds.alpha)?.split(':')[0];
    const r = id ? this.rule(id) : undefined;
    if (t.id === 'fl-strict') {
      const v = +t.value;
      if (this.custom && !confirm('Сменить строгость? Правила соберутся заново, ваши правки пропадут.')) {
        t.value = String(this.strict);
        return;
      }
      this.strict = v;
      this.rules = defaultRules(this.fd, v);
      this.custom = false;
      this.source = 'preset';
      this.msg = '';
      this.save();
    } else if (t.id === 'fl-file' && t.files?.[0]) {
      const f = t.files[0];
      f.text().then((text) => {
        const rules = parseFilter(text);
        if (!rules.length) {
          this.msg = 'В файле не найдено ни одного правила Show/Hide.';
        } else {
          this.rules = rules;
          this.custom = true;
          this.source = 'import';
          this.msg = `Загружено правил: ${rules.length} из «${f.name}». Строки, которые редактор не понимает, сохранятся как есть.`;
          this.save();
        }
        this.render();
      });
      return;
    } else if (t.id === 'fl-p-rarity') this.probe.rarity = t.value as ProbeItem['rarity'];
    else if (t.id === 'fl-p-ilvl') this.probe.ilvl = +t.value || 1;
    else if (t.id === 'fl-p-q') this.probe.quality = +t.value || 0;
    else if (t.id === 'fl-p-area') this.probe.area = +t.value || 1;
    else if (t.id === 'fl-p-wt') this.probe.waystoneTier = +t.value || 1;
    else if (r) {
      const s = r.style;
      if (ds.act) r.action = t.value as Rule['action'];
      else if (ds.snd !== undefined) s.sound = t.value ? { id: +t.value, vol: s.sound?.vol ?? 100 } : undefined;
      else if (ds.csnd !== undefined) {
        s.custom = t.value ? { file: t.value, vol: s.custom?.vol ?? 300, optional: true } : undefined;
        if (s.custom) playSound(s.custom.file, s.custom.vol);
      }
      else if (ds.isize !== undefined) s.icon = t.value === '' ? undefined : { size: +t.value as 0 | 1 | 2, colour: s.icon?.colour ?? 'White', shape: s.icon?.shape ?? 'Circle' };
      else if (ds.icol && s.icon) s.icon.colour = t.value as Colour;
      else if (ds.ishape && s.icon) s.icon.shape = t.value as Shape;
      else if (ds.beam !== undefined) s.beam = t.value ? { colour: t.value as Colour, temp: s.beam?.temp ?? false } : undefined;
      else if (ds.temp && s.beam) s.beam.temp = t.checked;
      else if (ds.on) {
        const key = ds.on.split(':')[1] as 'text' | 'border' | 'bg';
        if (t.checked) this.setColour(r, key, key === 'text' ? '#c8c8c8' : '#000000', key === 'bg' ? 240 : 255);
        else delete s[key];
      } else if (ds.conds !== undefined) {
        const parsed = parseFilter(`Show\n${t.value}`)[0];
        const bt = r.tier || r.utier ? r.conds.filter((c) => c.key === 'BaseType') : [];
        r.conds = [...bt, ...(parsed?.conds ?? [])];
      } else if (ds.umove) {
        const base = ds.base!;
        for (const x of this.rules.filter((y) => y.utier === 'top' || y.utier === 'mid')) {
          const c = x.conds.find((y) => y.key === 'BaseType');
          if (c) c.vals = c.vals.filter((v) => v !== base);
        }
        const c = this.rules.find((y) => y.utier === t.value)?.conds.find((y) => y.key === 'BaseType');
        if (c) c.vals.push(base);
        this.msg = `База «${this.uBases.get(base)?.baseRu ?? base}» перенесена.`;
      } else if (ds.move) {
        const en = ds.en!;
        const to = this.rules.find((x) => x.tier === t.value);
        const from = r.conds.find((c) => c.key === 'BaseType');
        const dest = to?.conds.find((c) => c.key === 'BaseType');
        if (from && dest && to !== r) {
          from.vals = from.vals.filter((v) => v !== en);
          dest.vals.push(en);
          this.msg = `«${this.itemRu(en)}» перенесён в тир ${t.value}.`;
        }
      } else if (ds.font || ds.vol || ds.cvol || ds.col || ds.alpha) return; // handled live in onInput
      this.edited();
    } else return;
    this.render();
  }

  private onInput(e: Event) {
    const t = e.target as HTMLInputElement;
    const ds = t.dataset;
    if (ds.usearch !== undefined) {
      this.uSearch = t.value;
      clearTimeout(this.timer);
      this.timer = window.setTimeout(() => this.render(), 200);
      return;
    }
    if (t.id === 'fl-search') {
      this.search = t.value;
      clearTimeout(this.timer);
      this.timer = window.setTimeout(() => this.render(), 150);
      return;
    }
    const id = ds.font ?? ds.vol ?? ds.cvol ?? (ds.col ?? ds.alpha)?.split(':')[0];
    const r = id ? this.rule(id) : undefined;
    if (!r) return;
    if (ds.font) r.style.font = +t.value;
    else if (ds.vol && r.style.sound) r.style.sound.vol = +t.value;
    else if (ds.cvol && r.style.custom) r.style.custom.vol = +t.value;
    else if (ds.col) this.setColour(r, ds.col.split(':')[1] as 'text', t.value);
    else if (ds.alpha) this.setColour(r, ds.alpha.split(':')[1] as 'text', undefined, +t.value);
    this.edited();
    // patch only the preview label: a full re-render would close the colour picker under the cursor
    const card = this.root.querySelector(`#rule-${r.id}`);
    const lbl = card?.querySelector('.fl-rule-h .fl-label-wrap');
    if (lbl) {
      const bt = r.conds.find((c) => c.key === 'BaseType');
      lbl.outerHTML = this.label(r.style, bt?.vals[0] ? this.itemRu(bt.vals[0]) : r.title, r.action === 'Hide');
    }
    const fontB = card?.querySelector(`[data-font="${r.id}"]`)?.parentElement?.querySelector('b');
    if (fontB && ds.font) fontB.textContent = t.value;
  }
}

/** Minimap icon shapes (approximate). */
function shapeSvg(shape: Shape, size: number): string {
  const P: Partial<Record<Shape, string>> = {
    Circle: '<circle cx="8" cy="8" r="6"/>',
    Diamond: '<path d="M8 1l7 7-7 7-7-7z"/>',
    Hexagon: '<path d="M8 1l6 3.5v7L8 15l-6-3.5v-7z"/>',
    Square: '<rect x="2" y="2" width="12" height="12"/>',
    Star: '<path d="M8 1l2 4.6 5 .5-3.8 3.3 1.1 4.9L8 11.8 3.7 14.3l1.1-4.9L1 6.1l5-.5z"/>',
    Triangle: '<path d="M8 1.5l7 12.5H1z"/>',
    Cross: '<path d="M6 1h4v5h5v4h-5v5H6v-5H1V6h5z"/>',
    Moon: '<path d="M10 1.5A6.5 6.5 0 1 0 14.5 11 5 5 0 0 1 10 1.5z"/>',
    Raindrop: '<path d="M8 1s5 5.5 5 8.5a5 5 0 0 1-10 0C3 6.5 8 1 8 1z"/>',
    Kite: '<path d="M8 1l5 5-5 9-5-9z"/>',
    Pentagon: '<path d="M8 1l7 5-2.7 8.5H3.7L1 6z"/>',
    UpsideDownHouse: '<path d="M2 2h12v7l-6 6-6-6z"/>',
  };
  return `<svg viewBox="0 0 16 16" width="${size}" height="${size}" fill="currentColor">${P[shape] ?? P.Circle}</svg>`;
}
