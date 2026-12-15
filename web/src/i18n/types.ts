export type Locale = 'ja' | 'en' | 'zh' | 'ko';

export const LOCALES: readonly Locale[] = ['ja', 'en', 'zh', 'ko'] as const;
export const DEFAULT_LOCALE: Locale = 'ja';

export const LOCALE_HTML_LANG: Record<Locale, string> = {
  ja: 'ja',
  en: 'en',
  zh: 'zh-CN',
  ko: 'ko',
};

export const LOCALE_OG: Record<Locale, string> = {
  ja: 'ja_JP',
  en: 'en_US',
  zh: 'zh_CN',
  ko: 'ko_KR',
};

export const LOCALE_LABEL: Record<Locale, string> = {
  ja: '日本語',
  en: 'English',
  zh: '简体中文',
  ko: '한국어',
};

export interface FeatureGridItem {
  title: string;
  body: string;
}

export interface FAQItem {
  q: string;
  a: string;
}

export interface CompareRow {
  label: string;
  diver: { kind: 'ok' | 'meh' | 'bad' | 'hot' | 'plain'; text: string };
  eagle: { kind: 'ok' | 'meh' | 'bad' | 'hot' | 'plain'; text: string };
}

export interface SiteCopy {
  meta: {
    title: string;
    description: string;
    ogTitle: string;
    ogDescription: string;
  };
  nav: {
    features: string;
    compare: string;
    source: string;
    faq: string;
    download: string;
  };
  hero: {
    eyebrow: string;
    headlineLead: string;
    headlineEm: string;
    headlineTrail: string;
    lede: string;
    fileClaimTitle: string;
    fileClaimBody: string;
    fileClaimItems: string[];
    ctaPrimary: string;
    ctaPrimarySub: string;
    ctaSecondary: string;
    stats: { value: string; label: string }[];
    deviceTitle: string;
    screenshotAlt: string;
  };
  features: {
    kicker: string;
    importNum: string;
    importHeading: string;
    importLede: string;
    importChips: {
      x: string[];
      pixiv: string[];
      url: string[];
    };
    importArrowChip: string;
    importMockTitle: string;
    importMockMeta: { key: string; value: string }[];
    importBullets: string[];
    boardNum: string;
    boardHeading: string;
    boardBody: string;
    boardToolbar: string[];
    boardMockCards: string[];
    boardMemoTitle: string;
    boardMemoBody: string;
    boardLayers: string[];
    boardInspectorTitle: string;
    boardInspectorRows: { key: string; value: string }[];
    dupNum: string;
    dupHeading: string;
    dupBody: string;
    dupGroup1: string;
    dupGroup2: string;
    tagNum: string;
    tagHeading: string;
    tagBody: string;
    grid: FeatureGridItem[];
  };
  compare: {
    kicker: string;
    rows: CompareRow[];
    sources: string;
  };
  openSource: {
    kicker: string;
    heading: string;
    body: string;
    items: { title: string; body: string }[];
    cta: string;
  };
  faq: {
    kicker: string;
    items: FAQItem[];
  };
  download: {
    kicker: string;
    cta: string;
    sub: string;
    note: string;
  };
  footer: {
    productHeading: string;
    productLinks: { label: string; href: string }[];
    projectHeading: string;
    projectLinks: { label: string; href: string }[];
    creditsHeading: string;
    credits: string;
    copyright: string;
  };
}
