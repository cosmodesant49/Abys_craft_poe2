// Item icons (game art © Grinding Gear Games, files from repoe-fork) served from the site's own icons/ folder.
// The single-file build sets window.__POE2_ICON_BASE to the published site, since files can't be inlined cheaply.
import type { BaseRow } from './types';

export function iconUrl(b: BaseRow | undefined): string | null {
  if (!b?.ic) return null;
  const base = (window as unknown as { __POE2_ICON_BASE?: string }).__POE2_ICON_BASE ?? import.meta.env.BASE_URL + 'icons/';
  return `${base}${b.ic}.webp`;
}

export function iconImg(b: BaseRow | undefined, cls = 'base-icon'): string {
  const u = iconUrl(b);
  return u ? `<img class="${cls}" src="${u}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : '';
}
