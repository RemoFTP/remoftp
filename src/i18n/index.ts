import { en } from './en';
import { fa } from './fa';
import type { Language } from '../types/api';

export function getDict(lang: Language) {
  return lang === 'fa' ? fa : en;
}

export function applyDocumentPreferences(lang: Language, theme: 'dark' | 'light'): void {
  const html = document.documentElement;
  html.lang = lang;
  html.dir = lang === 'fa' ? 'rtl' : 'ltr';
  if (theme === 'dark') html.classList.add('dark');
  else html.classList.remove('dark');
}
