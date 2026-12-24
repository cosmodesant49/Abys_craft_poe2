// "Крафт" page: item editor, currency/omen picker, every possible outcome with chances, success rate.
import type { DataFile, ModRow, BaseRow } from '../types';
import type { Analysis } from '../analyze';
import { tradeUrl, type TradeHost, type TradeStat } from '../trade';
import {
  Pool, distribution, successP, revealStats, revealOptions, divineP, divineRoll, sample, rng, cloneItem, sideCount, SIDE_LIMIT,
  type CItem, type CMod, type Rarity, type Distribution, type Goal,
} from './engine';
import { CURRENCIES, ECHOES, TIER_NAMES, type Currency } from './currency';
import { modText, familyText, tradeIds, shownValue } from './text';
import { familyKey } from '../tiers';
import { iconImg, curIcon } from '../icons';
import { modIcon } from './modicons';
import { fmtChaos } from '../filter/page';

const LS = 'poe2tier.craft.v1';
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const pct = (p: number) => (p <= 0 ? '0%' : p >= 0.9995 ? '100%' : p < 0.001 ? '<0.1%' : `${(p * 100).toFixed(p < 0.1 ? 1 : 0)}%`);

interface Prefs { decay: number; mode: Goal['mode']; divineQ: number }

export class CraftPage {
  private data: DataFile | null = null;
  private item: CItem | null = null;
  private history: CItem[] = [];
  private cur: Currency | null = null;
  private omens = new Set<string>();
  private essMod: string | null = null;
  private want = new Set<string>();
  private prefs: Prefs = { decay: 0.25, mode: 'any', divineQ: 0.5 };
  private pool: Pool | null = null;
  private poolKey = '';
  private reveal: { idx: number; options: ModRow[]; rerolled: boolean } | null = null;
  private echoes = false;
  private log: string[] = [];
  private trade: Map<string, { ex?: string; de?: string }> | null = null;
  private timer: number | undefined;
  private statusText = '';
  private prices: Record<string, number> = {};

  /** chaos prices by currency id (poe.ninja via the filter data) */
  setPrices(p: Record<string, number>) {
    this.prices = p;
    this.render();
  }

  private priceTag(id: string): string {
    const c = this.prices[id];
    return c === undefined ? '' : `<small class="price">${fmtChaos(c)}</small>`;
  }

  /** progress / errors of screenshot recognition started from this page */
  setStatus(text: string) {
    this.statusText = text;
    const el = this.root.querySelector('#cr-status');
    if (el) el.textContent = text;
  }

  constructor(private root: HTMLElement, private onScreenshot: () => void) {
    try {
      Object.assign(this.prefs, JSON.parse(localStorage.getItem(LS) ?? '{}'));
    } catch {
      /* storage unavailable */
    }
    root.addEventListener('click', (e) => this.onClick(e));
    root.addEventListener('change', (e) => this.onChange(e));
    root.addEventListener('input', (e) => this.onInput(e));
  }

  setData(d: DataFile) {
    this.data = d;
    this.trade = tradeIds(d);
    this.render();
  }

  get state() {
    return { item: this.item, cur: this.cur?.id, want: [...this.want] };
  }

  /** Take the item recognised on the "Тир по скриншоту" page. */
  importAnalysis(a: Analysis, ilvl?: number) {
    if (!a.base) return;
    const mods: CMod[] = [];
    const seen = new Set<string>();
    for (const l of a.props) {
      const m = l.options[0];
      if (!m || seen.has(m.mod.id)) continue;
      seen.add(m.mod.id);
      mods.push({ mod: m.mod, side: m.mod.t, vals: m.values, desecrated: !!m.mod.d });
    }
    // open Well of Souls: one unrevealed mod; the recognised options become a "real" reveal
    const options = a.variants.map((v) => v.best?.mod).filter((m): m is ModRow => !!m);
    this.setItem({ base: a.base, ilvl: ilvl ?? this.item?.ilvl ?? 82, rarity: mods.length > 2 ? 'rare' : mods.length ? 'magic' : 'normal', mods });
    if (options.length) {
      const side = options[0].t;
      const v: CMod = { side, desecrated: true, veiled: { minLvl: 0 } };
      this.item!.mods.push(v);
      this.reveal = { idx: this.item!.mods.length - 1, options, rerolled: true };
      this.log.unshift('Перенесён предмет со скриншота с открытым Колодцем душ: варианты — как на скриншоте.');
    } else this.log.unshift('Перенесён предмет со скриншота.');
    this.render();
  }

  private setItem(it: CItem) {
    this.item = it;
    this.history = [];
    this.reveal = null;
    this.want.clear();
  }

  private savePrefs() {
    try {
      localStorage.setItem(LS, JSON.stringify(this.prefs));
    } catch {
      /* ignore */
    }
  }

  private getPool(): Pool | null {
    if (!this.item || !this.data) return null;
    const k = this.item.base.id + '|' + this.prefs.decay;
    if (k !== this.poolKey) {
      this.pool = new Pool(this.data.mods, this.item.base, this.prefs.decay);
      this.poolKey = k;
    }
    return this.pool;
  }

  private tierLabel(m: ModRow): string {
    const t = this.getPool()?.tier.get(m.id);
    return t ? `T${t.tier} из ${t.total}` : '';
  }

  private name(id: string) {
    return this.data?.cur[id] ?? id;
  }

  private tradeSettings(): { host: TradeHost; league: string; minFactor: number } {
    try {
      const s = JSON.parse(localStorage.getItem('poe2tier.settings.v1') ?? '{}');
      return { host: s.host === 'www' ? 'www' : 'ru', league: s.league || 'Conquerors of Wraeclast', minFactor: s.minFactor ?? 0.9 };
    } catch {
      return { host: 'ru', league: 'Conquerors of Wraeclast', minFactor: 0.9 };
    }
  }

  private tradeLink(it: CItem): string | null {
    if (!this.data || !this.trade) return null;
    const stats: TradeStat[] = [];
    for (const c of it.mods) {
      if (!c.mod) continue;
      c.mod.st.forEach(([id, lo], i) => {
        const t = this.trade!.get(id);
        stats.push({ stat: id, value: shownValue(this.data!, id, c.vals?.[i] ?? lo), ex: t?.ex, de: t?.de });
      });
    }
    if (!stats.length) return null;
    const s = this.tradeSettings();
    return tradeUrl({ ...s, category: this.data.classes[it.base.cls]?.trade, stats, defences: { ar: 0, ev: 0, es: 0 } });
  }

  // ------------------------------------------------------------ render

  render() {
    const d = this.data;
    if (!d) {
      this.root.innerHTML = '<p class="empty">Загрузка данных…</p>';
      return;
    }
    const focus = (document.activeElement as HTMLElement | null)?.id;
    this.root.innerHTML = `
      <header class="top"><h1>Крафт <small>симулятор сфер, эссенций и костей</small></h1>
      <p>Выберите предмет и валюту: сайт покажет все возможные изменения и их шансы. Отметьте, какие исходы вас устраивают, — получите процент успешных крафтов.</p></header>
      <p id="cr-status" class="meta" role="status">${esc(this.statusText)}</p>
      ${this.itemBlock()}
      ${this.item ? this.currencyBlock() + this.outcomeBlock() : ''}
      ${this.assumptions()}`;
    if (focus) document.getElementById(focus)?.focus();
  }

  private itemBlock(): string {
    const it = this.item;
    const head = `<section class="panel cr-item">
      <div class="cr-row">
        ${iconImg(it?.base)}
        <label class="grow">База предмета<input id="cr-base" data-basepick autocomplete="off" value="${esc(it?.base.ru ?? '')}" placeholder="например, Большой шлем стража"></label>
        <label>Уровень предмета<input id="cr-ilvl" type="number" min="1" max="100" value="${it?.ilvl ?? 82}"></label>
        <label>Редкость<select id="cr-rarity" ${it ? '' : 'disabled'}>
          ${(['normal', 'magic', 'rare'] as Rarity[]).map((r) => `<option value="${r}" ${it?.rarity === r ? 'selected' : ''}>${{ normal: 'обычный', magic: 'магический', rare: 'редкий' }[r]}</option>`).join('')}
        </select></label>
        <button class="btn ghost" id="cr-shot" title="Распознать скриншот на странице «Тир по скриншоту» и перенести сюда">Со скриншота</button>
      </div>`;
    if (!it) return head + '<p class="empty">Введите базу или вставьте скриншот (Ctrl+V) — предмет перенесётся со страницы распознавания.</p></section>';
    const rows = it.mods
      .map((c, i) => {
        const kind = c.side === 'p' ? 'префикс' : 'суффикс';
        if (!c.mod)
          return `<li class="veiled"><span class="side">${kind}</span> <b>Неизвестное очернённое свойство</b>${c.veiled?.minLvl ? ` <span class="meta">варианты уровня ${c.veiled.minLvl}+</span>` : ''}${c.veiled?.lord ? ` <span class="meta">гарантия: ${c.veiled.lord}</span>` : ''}
            <button class="btn small" data-reveal="${i}">Колодец душ</button><button class="x" data-del="${i}" title="Убрать">×</button></li>`;
        return `<li class="${c.desecrated ? 'des' : ''}"><span class="side">${kind}</span> ${modIcon(c.mod)}<span class="line-text">${esc(modText(this.data!, c.mod, c.vals))}</span>
          <span class="tier">${this.tierLabel(c.mod)}</span>${c.fractured ? ' <span class="badge gold">расколото</span>' : ''}
          <label class="chk" title="Если это свойство пропадёт — крафт считается неудачным"><input type="checkbox" data-keep="${i}" ${c.keep ? 'checked' : ''}> нельзя терять</label>
          <button class="x" data-del="${i}" title="Убрать">×</button></li>`;
      })
      .join('');
    const pool = this.getPool()!;
    const free = (s: 'p' | 's') => SIDE_LIMIT[it.rarity] - sideCount(it, s);
    const opts = (s: 'p' | 's') =>
      [...pool.families.values()]
        .filter((f) => f[0].t === s && f[0].d === 0)
        .map((f) => `<optgroup label="${esc(familyText(this.data!, f))}">${f.slice().reverse().map((m) => `<option value="${m.id}">${esc(this.tierLabel(m))} · ур. ${m.lvl} · ${esc(modText(this.data!, m))}</option>`).join('')}</optgroup>`)
        .join('');
    const link = this.tradeLink(it);
    return `${head}
      <p class="meta">Префиксы: ${sideCount(it, 'p')}/${SIDE_LIMIT[it.rarity]}, суффиксы: ${sideCount(it, 's')}/${SIDE_LIMIT[it.rarity]}</p>
      ${sideCount(it, 'p') > SIDE_LIMIT[it.rarity] || sideCount(it, 's') > SIDE_LIMIT[it.rarity] ? '<p class="warn">Свойств больше, чем позволяет редкость. Возможно, одна из строк — от руны или зачарования: уберите лишнее (×), иначе шансы будут неточными.</p>' : ''}
      <ul class="cr-mods">${rows || '<li class="empty">Свойств нет</li>'}</ul>
      <div class="cr-row">
        <select id="cr-addmod" class="grow"><option value="">+ добавить свойство вручную…</option>
          <optgroup label="── Префиксы (свободно ${Math.max(0, free('p'))})"></optgroup>${opts('p')}
          <optgroup label="── Суффиксы (свободно ${Math.max(0, free('s'))})"></optgroup>${opts('s')}
        </select>
        ${this.history.length ? `<button class="btn ghost" id="cr-undo">Отменить (${this.history.length})</button>` : ''}
        ${link ? `<a class="btn ghost" href="${esc(link)}" target="_blank" rel="noopener">Похожие на трейде</a>` : ''}
      </div>
      ${this.reveal ? this.revealBlock() : ''}
      ${this.log.length ? `<details class="raw"><summary>История (${this.log.length})</summary><ol>${this.log.map((l) => `<li>${esc(l)}</li>`).join('')}</ol></details>` : ''}
    </section>`;
  }

  private currencyBlock(): string {
    const it = this.item!;
    const groups: [Currency['group'], string][] = [['orb', 'Сферы'], ['essence', 'Эссенции'], ['bone', 'Кости (осквернение)']];
    const essMod = this.essMod ? this.data!.mods.find((m) => m.id === this.essMod) : undefined;
    const btn = (c: Currency) => {
      const why = c.check(it, this.omens, essMod);
      return `<button class="cur${this.cur?.id === c.id ? ' on' : ''}${why ? ' off' : ''}" data-cur="${c.id}" title="${esc(c.hint + (why ? ' — ' + why : ''))}">${curIcon(this.data!, c.id)}${esc(this.name(c.id))}${this.priceTag(c.id)}</button>`;
    };
    const avail = CURRENCIES.filter((c) => this.data!.cur[c.id]);
    const essence = avail.filter((c) => c.group === 'essence');
    const essTiers: [string, string][] = [['CurrencyLesserEssence', 'малые'], ['CurrencyEssence', 'обычные'], ['CurrencyGreaterEssence', 'большие'], ['CurrencyPerfectEssence', 'совершенные'], ['CurrencyCorruptedEssence', 'искажённые']];
    const essBtn = (c: Currency) => {
      const why = c.check(it, this.omens, essMod);
      const name = this.name(c.id);
      return `<button class="cur ess${this.cur?.id === c.id ? ' on' : ''}${why ? ' off' : ''}" data-cur="${c.id}" title="${esc(name + (this.prices[c.id] !== undefined ? ' (' + fmtChaos(this.prices[c.id]) + ')' : '') + ' — ' + c.hint + (why ? ' — ' + why : ''))}" aria-label="${esc(name)}">${curIcon(this.data!, c.id, 'cur-icon ess-icon') || esc(name)}</button>`;
    };
    const essSel = essTiers
      .map(([pre, title]) => {
        const l = essence.filter((c) => c.id.startsWith(pre));
        return l.length ? `<div class="cur-row"><span class="meta tiny">${title}</span>${l.map(essBtn).join('')}</div>` : '';
      })
      .join('');
    let omens = '';
    if (this.cur) {
      const c = this.cur;
      const why = c.check(it, this.omens, essMod);
      omens = `<div class="cr-cur-info">${curIcon(this.data!, c.id, 'cur-icon big')}<b>${esc(this.name(c.id))}</b>${this.priceTag(c.id)}: ${esc(c.hint)}${why ? ` <span class="warn">— ${esc(why)}</span>` : ''}
        ${c.omens.length ? `<div class="omens">${c.omens.map((o) => `<label class="chk" title="${esc(o.hint)}"><input type="checkbox" data-omen="${o.id}" ${this.omens.has(o.id) ? 'checked' : ''}> ${curIcon(this.data!, o.id)}${esc(this.name(o.id))}${this.priceTag(o.id)} <span class="meta">(${esc(o.hint)})</span></label>`).join('')}</div>` : ''}
        ${c.needsMod ? this.essPicker() : ''}
        ${c.divine ? `<label class="cr-slider">Цель: все свойства с отметкой «нельзя терять» (или все, если отметок нет) в верхних <b>${Math.round((1 - this.prefs.divineQ) * 100)}%</b> диапазона<input id="cr-q" type="range" min="0" max="95" step="5" value="${Math.round(this.prefs.divineQ * 100)}"></label>` : ''}
      </div>`;
    }
    return `<section class="panel"><h3>Валюта</h3>
      ${groups
        .filter(([g]) => g !== 'essence')
        .map(([g, title]) => {
          const list = avail.filter((c) => c.group === g);
          if (g === 'orb') {
            const tiers = [0, 1, 2].map((t) => list.filter((c) => (t === 0 ? !/[23]$/.test(c.id) : c.id.endsWith(String(t + 1)))));
            return `<div class="cur-group"><span class="meta">${title}</span>${tiers.map((l, t) => `<div class="cur-row"><span class="meta tiny">${TIER_NAMES[t]}</span>${l.map(btn).join('')}</div>`).join('')}</div>`;
          }
          return `<div class="cur-group"><span class="meta">${title}</span><div class="cur-row">${list.map(btn).join('')}</div></div>`;
        })
        .join('')}
      <div class="cur-group"><span class="meta">Эссенции <span class="tiny">(название — при наведении и в описании ниже)</span></span>${essSel}</div>
      ${omens}
    </section>`;
  }

  private essPicker(): string {
    const it = this.item!;
    const pool = this.getPool()!;
    const fams = [...pool.families.values()].filter((f) => f[0].d === 0);
    return `<label class="grow">Гарантированное свойство эссенции <span class="meta">(какое свойство даёт каждая эссенция, в открытых данных нет — выберите его)</span>
      <select id="cr-essmod"><option value="">выберите…</option>${fams
        .map((f) => `<optgroup label="${f[0].t === 'p' ? 'Префикс' : 'Суффикс'}: ${esc(familyText(this.data!, f))}">${f
          .filter((m) => m.lvl <= it.ilvl)
          .reverse()
          .map((m) => `<option value="${m.id}" ${this.essMod === m.id ? 'selected' : ''}>${esc(this.tierLabel(m))} · ${esc(modText(this.data!, m))}</option>`)
          .join('')}</optgroup>`)
        .join('')}</select></label>`;
  }

  private dist: { key: string; d: Distribution } | null = null;

  private outcomeBlock(): string {
    const it = this.item!;
    const c = this.cur;
    if (!c) return '<section class="panel"><p class="empty">Выберите валюту — здесь появятся все варианты изменений и шансы.</p></section>';
    const essMod = this.essMod ? this.data!.mods.find((m) => m.id === this.essMod) : undefined;
    const why = c.check(it, this.omens, essMod);
    if (why) return `<section class="panel"><p class="warn">Нельзя применить: ${esc(why)}.</p></section>`;
    if (c.needsMod && !essMod) return '<section class="panel"><p class="empty">Выберите гарантированное свойство эссенции.</p></section>';
    const pool = this.getPool()!;
    if (c.divine) {
      const marked = it.mods.filter((m) => m.keep && m.mod);
      const target = marked.length ? marked : it.mods.filter((m) => m.mod);
      const p = divineP(target, this.prefs.divineQ);
      return `<section class="panel"><h3>Исходы</h3>${this.summary(p, true)}
        <p class="meta">Шанс, что ${marked.length ? 'отмеченные свойства' : 'все свойства'} лягут в верхние ${Math.round((1 - this.prefs.divineQ) * 100)}% своих диапазонов (значения внутри диапазона равновероятны).</p>
        <div class="cr-row"><button class="btn" id="cr-apply">Применить (случайно)</button></div></section>`;
    }
    const ops = c.ops(it, this.omens, essMod);
    const key = JSON.stringify([it.base.id, it.ilvl, it.rarity, it.mods.map((m) => [m.mod?.id, m.side, m.fractured, m.desecrated, !!m.veiled]), c.id, [...this.omens], this.essMod, this.prefs.decay]);
    if (this.dist?.key !== key) this.dist = { key, d: distribution(pool, it, ops) };
    const d = this.dist.d;
    if (d.empty) return '<section class="panel"><p class="warn">Эта валюта сейчас ничего не изменит (нет подходящих свойств).</p></section>';
    const goal: Goal = { want: this.want, mode: this.prefs.mode };
    const p = successP(d, goal);
    const adds = d.addP.size > 0;

    // removals
    const rem = [...d.removeP].filter(([, v]) => v > 0);
    const remHtml = rem.length
      ? `<h4>Что может пропасть</h4><ul class="cr-rem">${rem
          .sort((a, b) => b[1] - a[1])
          .map(([m, v]) => `<li class="${m.keep ? 'bad' : ''}"><b>${pct(v)}</b> ${modIcon(m.mod)}${esc(m.mod ? modText(this.data!, m.mod, m.vals) : 'неизвестное очернённое свойство')}${m.keep ? ' <span class="warn">(нельзя терять)</span>' : ''}</li>`)
          .join('')}</ul>`
      : '';
    const fr = [...d.fractureP];
    const frHtml = fr.length
      ? `<h4>Что расколется</h4><p class="meta">Отметьте «нельзя терять» у свойства, которое хотите закрепить: успех — если расколется оно.</p><ul class="cr-rem">${fr
          .map(([m, v]) => `<li><b>${pct(v)}</b> ${esc(m.mod ? modText(this.data!, m.mod, m.vals) : 'неизвестное свойство')}</li>`)
          .join('')}</ul>`
      : '';
    const veil = d.veilSide.p + d.veilSide.s > 0
      ? `<h4>Неизвестное очернённое свойство</h4><p>префикс: <b>${pct(d.veilSide.p)}</b>, суффикс: <b>${pct(d.veilSide.s)}</b>. Варианты раскрываются в Колодце душ — кнопка у свойства после применения.</p>`
      : '';
    return `<section class="panel"><h3>Исходы ${d.exact ? '' : '<span class="meta">(≈, оценка по 10 000 симуляций)</span>'}</h3>
      ${this.summary(p, adds)}
      <div class="cr-row">
        <button class="btn" id="cr-apply">Применить (случайно)</button>
        ${adds ? `<label class="chk">успех, если <select id="cr-mode"><option value="any" ${this.prefs.mode === 'any' ? 'selected' : ''}>хотя бы одно новое свойство отмечено</option><option value="all" ${this.prefs.mode === 'all' ? 'selected' : ''}>все новые свойства отмечены</option></select></label>` : ''}
      </div>
      ${remHtml}${frHtml}${veil}
      ${adds ? this.addTable(d.addP, pool, 'Что может добавиться') : ''}
    </section>`;
  }

  private summary(p: number, hasGoal: boolean): string {
    const tries = p > 0 ? Math.ceil(1 / p) : Infinity;
    return `<div class="cr-sum">
      <div class="ok"><b>${pct(p)}</b><span>успех</span></div>
      <div class="bad"><b>${pct(1 - p)}</b><span>в мусор</span></div>
      <div><b>${tries === Infinity ? '—' : tries > 1e6 ? '>1 млн' : '~' + tries}</b><span>попыток в среднем</span></div>
      ${hasGoal && !this.want.size ? '<p class="meta">Отметьте ниже тиры, которые вас устраивают, — проценты пересчитаются.</p>' : ''}
    </div>`;
  }

  /** Families with per-tier chances; tiers are clickable to mark them as wanted. */
  private addTable(addP: Map<string, number>, pool: Pool, title: string): string {
    const fams = new Map<string, { fam: ModRow[]; p: number }>();
    for (const [id, v] of addP) {
      const m = pool.mods.find((x) => x.id === id)!;
      const k = familyKey(m);
      const f = fams.get(k) ?? { fam: pool.family(m), p: 0 };
      f.p += v;
      fams.set(k, f);
    }
    const sideHtml = (s: 'p' | 's') => {
      const list = [...fams.values()].filter((f) => f.fam[0].t === s).sort((a, b) => b.p - a.p);
      if (!list.length) return '';
      return `<div class="cr-side"><h4>${s === 'p' ? 'Префиксы' : 'Суффиксы'} <span class="meta">${pct(list.reduce((a, f) => a + f.p, 0))}</span></h4>${list
        .map(({ fam, p }) => {
          const all = fam.filter((m) => addP.has(m.id));
          const allOn = all.every((m) => this.want.has(m.id));
          const chips = fam
            .slice()
            .reverse()
            .map((m) => {
              const v = addP.get(m.id);
              const t = pool.tier.get(m.id)!;
              if (!v) return `<span class="chip na" title="недоступен: уровень ${m.lvl}">T${t.tier}</span>`;
              return `<button class="chip${this.want.has(m.id) ? ' on' : ''}" data-want="${m.id}" title="ур. ${m.lvl}: ${esc(modText(this.data!, m))}">T${t.tier} <small>${pct(v)}</small></button>`;
            })
            .join('');
          return `<div class="fam${allOn ? ' on' : ''}"><div class="fam-h"><label class="chk"><input type="checkbox" data-fam="${all.map((m) => m.id).join(',')}" ${allOn ? 'checked' : ''}>
            ${modIcon(fam[0])}<span class="${fam[0].d ? 'des-text' : 'line-text'}">${esc(familyText(this.data!, fam))}</span></label><b>${pct(p)}</b></div><div class="chips">${chips}</div></div>`;
        })
        .join('')}</div>`;
    };
    return `<h4>${title}</h4>
      <div class="cr-quick">Отметить везде: ${[1, 2, 3, 4].map((t) => `<button class="chip" data-top="${t}">T1${t > 1 ? '–T' + t : ''}</button>`).join('')}<button class="chip" data-top="0">снять всё</button></div>
      <div class="cr-sides">${sideHtml('p')}${sideHtml('s')}</div>`;
  }

  private revealBlock(): string {
    const it = this.item!;
    const r = this.reveal!;
    const v = it.mods[r.idx];
    if (!v?.veiled) return '';
    const pool = this.getPool()!;
    const st = revealStats(pool, it, v, this.want, 6000);
    const opts = r.options.length
      ? `<div class="cards">${r.options
          .map((m, i) => `<div class="card${this.want.has(m.id) ? ' use' : ''}"><span class="vline">${modIcon(m)}<span class="line-text">${esc(modText(this.data!, m))}</span></span>
            <span class="tier">${this.tierLabel(m)}</span><button class="btn small" data-take="${i}">Выбрать</button></div>`)
          .join('')}</div>`
      : '';
    return `<div class="panel2 cr-reveal"><h4>Колодец душ: ${v.side === 'p' ? 'префикс' : 'суффикс'}</h4>
      <p>Шанс, что среди ${3} вариантов будет хотя бы один отмеченный: <b>${pct(st.pAny)}</b>${` · со знамением «${esc(this.name(ECHOES.id))}» (переброс): <b>${pct(st.pAnyEcho)}</b>`}</p>
      <div class="cr-row"><button class="btn" id="cr-reveal-roll">${r.options.length ? 'Перебросить варианты' : 'Раскрыть (случайно)'}</button>
        <label class="chk" title="${esc(ECHOES.hint)}"><input type="checkbox" id="cr-echo" ${this.echoes ? 'checked' : ''}> ${curIcon(this.data!, ECHOES.id)}${esc(this.name(ECHOES.id))}</label>
        <button class="btn ghost" id="cr-reveal-close">Скрыть</button></div>
      ${opts}
      ${this.addTable(st.appear, pool, 'Какие варианты могут выпасть (шанс появиться среди трёх)')}
    </div>`;
  }

  private assumptions(): string {
    return `<details class="raw"><summary>Как считаются шансы и что здесь оценка</summary>
      <ul>
        <li><b>Настоящих весов выпадения нет в открытых данных PoE2</b> (это прямо пишут poe2db и Craft of Exile). Поэтому вес тира — оценка: каждый следующий тир выше в <b>${(1 / (1 - this.prefs.decay)).toFixed(2)}</b> раза реже предыдущего.
          <label class="cr-slider">Редкость высоких тиров: <b>${Math.round(this.prefs.decay * 100)}%</b> (0 — все тиры равновероятны)<input id="cr-decay" type="range" min="0" max="60" step="5" value="${Math.round(this.prefs.decay * 100)}"></label></li>
        <li>Точно по данным игры: какие свойства и тиры могут быть на базе, уровень свойства не выше уровня предмета, одно свойство на группу, лимиты 1+1 (магический) и 3+3 (редкий), минимальный уровень свойства Greater/Perfect сфер (превращение и усиление 44/70, остальные 35/50), ограничения костей (обглоданная — предмет до 64 ур., древняя — свойства 40+ ур.), эффекты знамений.</li>
        <li>Допущения: Колодец душ предлагает 3 варианта разных групп из обычных и очернённых свойств той стороны (префикс/суффикс), которая выбрана при осквернении; сторона без знамения — случайная из свободных; «того же типа» у знамений единства = общий тег свойства.</li>
        <li>Не моделируется: сфера ваал, сфера удачи, катализаторы, знамение разложения.</li>
      </ul></details>`;
  }

  // ------------------------------------------------------------ events

  private modById(id: string) {
    return this.data!.mods.find((m) => m.id === id);
  }

  private push() {
    if (this.item) this.history.push(cloneItem(this.item));
    if (this.history.length > 50) this.history.shift();
  }

  private onClick(e: Event) {
    const t = (e.target as HTMLElement).closest<HTMLElement>('button, [data-want]');
    if (!t || !this.data) return;
    const ds = t.dataset;
    if (t.id === 'cr-shot') return this.onScreenshot();
    if (ds.cur) {
      this.cur = CURRENCIES.find((c) => c.id === ds.cur) ?? null;
      this.omens.clear();
    } else if (ds.want) {
      this.want.has(ds.want) ? this.want.delete(ds.want) : this.want.add(ds.want);
    } else if (ds.top !== undefined) {
      const top = +ds.top;
      this.want.clear();
      const pool = this.getPool();
      if (top && pool) for (const m of pool.mods) if (pool.tier.get(m.id)!.tier <= top) this.want.add(m.id);
    } else if (ds.del !== undefined && this.item) {
      this.push();
      this.item.mods.splice(+ds.del, 1);
      this.reveal = null;
    } else if (ds.reveal !== undefined) {
      this.reveal = { idx: +ds.reveal, options: [], rerolled: false };
    } else if (ds.take !== undefined && this.item && this.reveal) {
      const m = this.reveal.options[+ds.take];
      this.push();
      const v = this.item.mods[this.reveal.idx];
      this.item.mods[this.reveal.idx] = { mod: m, side: m.t, desecrated: true, keep: v.keep, vals: divineRoll({ mod: m, side: m.t }, rng(Date.now())) };
      this.log.unshift(`Колодец душ: выбрано «${modText(this.data, m)}» (${this.tierLabel(m)}).`);
      this.reveal = null;
    } else if (t.id === 'cr-reveal-roll' && this.item && this.reveal) {
      const v = this.item.mods[this.reveal.idx];
      if (this.reveal.options.length && !this.echoes) {
        this.log.unshift('Переброс вариантов возможен только со знамением отголосков Бездны (отметьте его).');
      } else {
        this.reveal.options = revealOptions(this.getPool()!, this.item, v, rng(Date.now()));
        if (this.reveal.rerolled) this.echoes = false;
        this.reveal.rerolled = true;
      }
    } else if (t.id === 'cr-reveal-close') {
      this.reveal = null;
    } else if (t.id === 'cr-undo' && this.history.length) {
      this.item = this.history.pop()!;
      this.reveal = null;
      this.log.unshift('Отмена последнего действия.');
    } else if (t.id === 'cr-apply') this.apply();
    else return;
    this.render();
  }

  private apply() {
    const it = this.item, c = this.cur;
    if (!it || !c) return;
    const essMod = this.essMod ? this.modById(this.essMod) : undefined;
    if (c.check(it, this.omens, essMod)) return;
    const r = rng(Date.now() ^ (Math.random() * 1e9));
    this.push();
    if (c.divine) {
      for (const m of it.mods) if (m.mod) m.vals = divineRoll(m, r);
      this.log.unshift(`${this.name(c.id)}: значения переброшены.`);
      return;
    }
    const o = sample(this.getPool()!, it, c.ops(it, this.omens, essMod), r);
    this.item = o.item;
    for (const m of this.item.mods) if (m.mod && !m.vals) m.vals = divineRoll(m, r);
    const parts: string[] = [];
    if (o.removed.length) parts.push('убрано: ' + o.removed.map((m) => (m.mod ? modText(this.data!, m.mod, m.vals) : 'неизвестное')).join('; '));
    if (o.added.length) parts.push('добавлено: ' + o.added.map((m) => `${modText(this.data!, m)} (${this.tierLabel(m)})`).join('; '));
    if (o.fractured) parts.push('расколото: ' + (o.fractured.mod ? modText(this.data!, o.fractured.mod, o.fractured.vals) : ''));
    if (o.veiled) parts.push(`неизвестное очернённое свойство (${o.veiled.side === 'p' ? 'префикс' : 'суффикс'})`);
    const ok = o.removed.every((m) => !m.keep) && (!o.added.length || (this.prefs.mode === 'all' ? o.added.every((m) => this.want.has(m.id)) : o.added.some((m) => this.want.has(m.id))));
    this.log.unshift(`${this.name(c.id)}${this.omens.size ? ' + ' + [...this.omens].map((x) => this.name(x)).join(', ') : ''}: ${parts.join(', ') || 'без изменений'}${this.want.size || o.removed.length ? (ok ? ' — успех' : ' — мимо') : ''}.`);
    if (o.veiled) this.reveal = { idx: this.item.mods.indexOf(o.veiled), options: [], rerolled: false };
    if (this.log.length > 100) this.log.pop();
  }

  private onChange(e: Event) {
    const t = e.target as HTMLInputElement;
    if (!this.data) return;
    if (t.id === 'cr-base') {
      const b = findBase(this.data.bases, t.value);
      if (b) {
        this.setItem({ base: b, ilvl: this.item?.ilvl ?? 82, rarity: 'normal', mods: [] });
        this.log.unshift(`Новая база: ${b.ru}.`);
      }
    } else if (t.id === 'cr-ilvl' && this.item) {
      this.item.ilvl = Math.max(1, Math.min(100, +t.value || 1));
    } else if (t.id === 'cr-rarity' && this.item) {
      this.push();
      this.item.rarity = t.value as Rarity;
    } else if (t.id === 'cr-addmod' && this.item && t.value) {
      const m = this.modById(t.value)!;
      this.push();
      this.item.mods.push({ mod: m, side: m.t, vals: m.st.map(([, , hi]) => hi) });
      if (this.item.rarity === 'normal') this.item.rarity = 'magic';
      if (sideCount(this.item, m.t) > SIDE_LIMIT[this.item.rarity]) this.item.rarity = 'rare';
    } else if (t.dataset.keep !== undefined && this.item) {
      this.item.mods[+t.dataset.keep].keep = t.checked;
    } else if (t.dataset.omen) {
      t.checked ? this.omens.add(t.dataset.omen) : this.omens.delete(t.dataset.omen);
      // mutually exclusive pairs (prefix/suffix variants, lords)
      for (const pair of [['Prefix', 'Suffix'], ['Prefixes', 'Suffixes'], ['MaximumPrefixes', 'MaximumSuffixes'], ['Mod1', 'Mod2', 'Mod3']])
        for (const a of pair) if (t.checked && t.dataset.omen.endsWith(a)) for (const b of pair) if (b !== a) this.omens.delete(t.dataset.omen.slice(0, -a.length) + b);
    } else if (t.dataset.fam !== undefined) {
      for (const id of t.dataset.fam.split(',')) t.checked ? this.want.add(id) : this.want.delete(id);
    } else if (t.id === 'cr-mode') {
      this.prefs.mode = t.value as Goal['mode'];
      this.savePrefs();
    } else if (t.id === 'cr-essmod') {
      this.essMod = t.value || null;
    } else if (t.id === 'cr-echo') {
      this.echoes = t.checked;
    } else return;
    this.render();
  }

  private onInput(e: Event) {
    const t = e.target as HTMLInputElement;
    if (t.id === 'cr-decay' || t.id === 'cr-q') {
      if (t.id === 'cr-decay') this.prefs.decay = +t.value / 100;
      else this.prefs.divineQ = +t.value / 100;
      this.savePrefs();
      clearTimeout(this.timer);
      this.timer = window.setTimeout(() => this.render(), 200);
    }
  }
}

function findBase(bases: BaseRow[], name: string): BaseRow | undefined {
  const n = name.trim().toLowerCase().replace(/ё/g, 'е');
  return bases.find((b) => b.ru.toLowerCase().replace(/ё/g, 'е') === n);
}
