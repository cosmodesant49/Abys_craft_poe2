// Item icons (game art © Grinding Gear Games, files from repoe-fork) served from the site's own icons/ folder.
// The single-file build sets window.__POE2_ICON_BASE to the published site, since files can't be inlined cheaply.
import type { BaseRow, DataFile } from './types';

const iconBase = () => (window as unknown as { __POE2_ICON_BASE?: string }).__POE2_ICON_BASE ?? import.meta.env.BASE_URL + 'icons/';

export function iconUrl(b: BaseRow | undefined): string | null {
  return b?.ic ? `${iconBase()}${b.ic}.webp` : null;
}

/** Icon of a currency / omen / bone by its id in data.cur. */
export function curIcon(data: DataFile, id: string, cls = 'cur-icon'): string {
  const p = data.curIc?.[id];
  return p ? `<img class="${cls}" src="${iconBase()}${p}.webp" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : '';
}

export function iconImg(b: BaseRow | undefined, cls = 'base-icon'): string {
  const u = iconUrl(b);
  return u ? `<img class="${cls}" src="${u}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : '';
}
