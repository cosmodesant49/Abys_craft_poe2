// Base autocomplete with icons. A native <datalist> cannot show images, so this is a small combobox.
// Works by delegation for any <input data-basepick>; pages re-render their HTML freely.
// Choosing a base sets input.value and dispatches a bubbling "change" event, so page handlers stay as they are.
import type { DataFile, BaseRow } from './types';
import { iconUrl } from './icons';

const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е').trim();
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const MAX = 60;

export function installBasePicker(getData: () => DataFile | null) {
  let list: BaseRow[] = [];
  let listFor: DataFile | null = null;
  const bases = () => {
    const d = getData();
    if (d && d !== listFor) {
      const seen = new Set<string>();
      list = d.bases.filter((b) => (seen.has(b.ru) ? false : (seen.add(b.ru), true))).sort((a, b) => a.ru.localeCompare(b.ru, 'ru'));
      listFor = d;
    }
    return list;
  };
  const classRu = (b: BaseRow) => getData()?.classes[b.cls]?.ru ?? '';

  const box = document.createElement('div');
  box.className = 'bp';
  box.setAttribute('role', 'listbox');
  box.hidden = true;
  document.body.append(box);
  let input: HTMLInputElement | null = null;
  let items: BaseRow[] = [];
  let active = -1;

  const place = () => {
    if (!input) return;
    const r = input.getBoundingClientRect();
    box.style.left = `${r.left}px`;
    box.style.top = `${r.bottom + 2}px`;
    box.style.width = `${Math.max(r.width, Math.min(360, window.innerWidth - r.left - 8))}px`;
    box.style.maxHeight = `${Math.max(160, Math.min(420, window.innerHeight - r.bottom - 12))}px`;
  };

  const show = () => {
    if (!input) return;
    const q = norm(input.value);
    const all = bases();
    const starts: BaseRow[] = [], inside: BaseRow[] = [];
    for (const b of all) {
      const ru = norm(b.ru), en = norm(b.en);
      if (!q || ru.startsWith(q) || en.startsWith(q)) starts.push(b);
      else if (ru.includes(q) || en.includes(q) || norm(classRu(b)).includes(q)) inside.push(b);
    }
    items = [...starts, ...inside].slice(0, MAX);
    active = -1;
    if (!items.length || (items.length === 1 && norm(items[0].ru) === q)) return hide();
    box.innerHTML = items
      .map((b, i) => {
        const u = iconUrl(b);
        return `<div class="bp-item" role="option" data-i="${i}">${u ? `<img src="${u}" alt="" decoding="async" onerror="this.style.visibility='hidden'">` : '<span class="bp-noimg"></span>'}
          <span class="bp-name"><b>${esc(b.ru)}</b><small>${esc(b.en)} · ${esc(classRu(b))}</small></span></div>`;
      })
      .join('');
    box.hidden = false;
    place();
  };
  const hide = () => {
    box.hidden = true;
    active = -1;
  };
  const choose = (i: number) => {
    const b = items[i];
    if (!b || !input) return;
    input.value = b.ru;
    hide();
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const highlight = () => {
    box.querySelectorAll('.bp-item').forEach((el, i) => el.classList.toggle('on', i === active));
    box.querySelector('.bp-item.on')?.scrollIntoView({ block: 'nearest' });
  };

  const isPicker = (t: EventTarget | null): t is HTMLInputElement => t instanceof HTMLInputElement && t.dataset.basepick !== undefined;
  // on focus: open only while the field doesn't already hold a known base (pages re-focus it after re-render)
  document.addEventListener('focusin', (e) => {
    if (!isPicker(e.target)) return;
    input = e.target;
    const v = norm(input.value);
    if (v && bases().some((b) => norm(b.ru) === v)) return;
    show();
  });
  document.addEventListener('input', (e) => {
    if (!isPicker(e.target)) return;
    input = e.target;
    show();
  });
  document.addEventListener('keydown', (e) => {
    if (!isPicker(e.target) || box.hidden) return;
    if (e.key === 'ArrowDown') active = Math.min(items.length - 1, active + 1);
    else if (e.key === 'ArrowUp') active = Math.max(0, active - 1);
    else if (e.key === 'Enter' && active >= 0) choose(active);
    else if (e.key === 'Escape') hide();
    else return;
    e.preventDefault();
    highlight();
  });
  // mousedown keeps focus in the input (click would blur first)
  box.addEventListener('mousedown', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('.bp-item');
    if (!el) return;
    e.preventDefault();
    choose(+el.dataset.i!);
  });
  document.addEventListener('focusout', (e) => {
    if (isPicker(e.target)) setTimeout(() => document.activeElement !== input && hide(), 100);
  });
  window.addEventListener('resize', () => !box.hidden && place());
  window.addEventListener('scroll', () => !box.hidden && place(), true);
}
