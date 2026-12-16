/** All user-facing text lives in en.json / de.json. Look strings up with t('key'). */
import de from './de.json';
import en from './en.json';

export type Lang = 'en' | 'de';
export type TextKey = keyof typeof en;

const dictionaries: Record<Lang, Record<TextKey, string>> = { en, de };
const STORAGE_KEY = 'ls.lang';

let current: Lang = (localStorage.getItem(STORAGE_KEY) as Lang | null) ??
  (navigator.language.toLowerCase().startsWith('de') ? 'de' : 'en');
const listeners = new Set<() => void>();

export const lang = (): Lang => current;
export const t = (key: TextKey): string => dictionaries[current][key];

export function setLang(l: Lang): void {
  current = l;
  localStorage.setItem(STORAGE_KEY, l);
  document.documentElement.lang = l;
  listeners.forEach((fn) => fn());
}

export function onLangChange(fn: () => void): void {
  listeners.add(fn);
}
