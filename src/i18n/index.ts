import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import LanguageDetector from "i18next-browser-languagedetector";

import ja from "./locales/ja.json";
import en from "./locales/en.json";
import zh from "./locales/zh.json";
import ko from "./locales/ko.json";

export const SUPPORTED_LOCALES = ["ja", "en", "zh", "ko"] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];

export const LOCALE_LABELS: Record<Locale, string> = {
  ja: "日本語",
  en: "English",
  zh: "简体中文",
  ko: "한국어",
};

export const LOCALE_KEY = "imagebox.locale";

void i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: {
      ja: { translation: ja },
      en: { translation: en },
      zh: { translation: zh },
      ko: { translation: ko },
    },
    fallbackLng: "ja",
    supportedLngs: SUPPORTED_LOCALES as unknown as string[],
    nonExplicitSupportedLngs: true,
    interpolation: {
      escapeValue: false, // React already escapes
    },
    detection: {
      // Persist the chosen locale under our app-scoped key. The detector also
      // checks the navigator language so first-run for a CN/KR/EN user feels
      // native, but we save to localStorage on changeLanguage().
      order: ["localStorage", "navigator"],
      lookupLocalStorage: LOCALE_KEY,
      caches: ["localStorage"],
    },
  });

export function setLocale(loc: Locale): Promise<unknown> {
  try {
    localStorage.setItem(LOCALE_KEY, loc);
  } catch {}
  return i18n.changeLanguage(loc);
}

export default i18n;
