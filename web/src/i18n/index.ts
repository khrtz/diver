import { ja } from './ja';
import { en } from './en';
import { zh } from './zh';
import { ko } from './ko';
import type { Locale, SiteCopy } from './types';
import { BASE } from './links';

export { LOCALES, DEFAULT_LOCALE, LOCALE_HTML_LANG, LOCALE_OG, LOCALE_LABEL } from './types';
export type { Locale, SiteCopy } from './types';

export const COPY: Record<Locale, SiteCopy> = {
  ja,
  en,
  zh,
  ko,
};

export function getCopy(locale: Locale): SiteCopy {
  return COPY[locale];
}

/**
 * Build path-with-locale prefix under the site base. The default locale (ja)
 * lives at the base itself, e.g. "/diver/"; others at "/diver/en/".
 */
export function localePath(locale: Locale, path = '/'): string {
  const cleanPath = path.replace(/^\//, '');
  if (locale === 'ja') return `${BASE}${cleanPath}`;
  return `${BASE}${locale}/${cleanPath}`;
}
