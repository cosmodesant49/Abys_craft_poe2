// Alert sounds from NeverSink's PoE2 filter (MIT License, (c) 2026 NeverSink):
// https://github.com/NeverSinkDev/NeverSink-Filter-for-PoE2/tree/main/(STYLE)%20CUSTOMSOUNDS
// Files are downloaded at build time into sounds/ and served by this site; the licence text sits next to them.
export const NS_SOUNDS: { file: string; ru: string }[] = [
  { file: '6veryvaluable.mp3', ru: 'NeverSink: очень ценное' },
  { file: '1maybevaluable.mp3', ru: 'NeverSink: возможно ценное' },
  { file: '2currency.mp3', ru: 'NeverSink: валюта' },
  { file: '3uniques.mp3', ru: 'NeverSink: уникальный' },
  { file: '4maps.mp3', ru: 'NeverSink: карты' },
  { file: '5highmaps.mp3', ru: 'NeverSink: высокие карты' },
  { file: '7chancing.mp3', ru: 'NeverSink: база для шанса' },
  { file: '12leveling.mp3', ru: 'NeverSink: прокачка' },
];

export function soundBase(): string {
  const icons = (window as unknown as { __POE2_ICON_BASE?: string }).__POE2_ICON_BASE;
  return icons ? icons.replace(/icons\/$/, 'sounds/') : import.meta.env.BASE_URL + 'sounds/';
}

let current: HTMLAudioElement | null = null;
/** Play a sound file at filter volume (0-300; 100 = normal). */
export function playSound(file: string, vol: number) {
  current?.pause();
  const a = new Audio(soundBase() + encodeURIComponent(file));
  a.volume = Math.max(0, Math.min(1, vol / 300));
  current = a;
  a.play().catch(() => {
    /* autoplay/network errors are shown by the caller's UI state only */
  });
}
