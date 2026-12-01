/**
 * Verified equivalent-page groups, identical on all four sites.
 * No translated URL is inferred from a slug or sitemap position.
 */
import groups from './hreflang-groups.json' with { type: 'json' };

export const DOMAINS = {
  de: 'https://hercules-merchandise.de',
  en: 'https://hercules-merchandise.co.uk',
  fr: 'https://hercules-merchandising.fr',
  nl: 'https://hercules-merchandise.nl'
} as const;

export type Locale = keyof typeof DOMAINS;
export type HreflangGroup = Partial<Record<Locale, string>>;

function normalizePath(path: string): string | undefined {
  if (!path.startsWith('/') || path.startsWith('//') || /[?#\\]/.test(path) || path.includes('//')) return;
  return path.endsWith('/') ? path : path + '/';
}

/** Reject conflicting groups at build time instead of emitting inconsistent sets. */
export function createHreflangLookup(equivalents: readonly HreflangGroup[]) {
  const index = new Map<string, HreflangGroup>();
  for (const group of equivalents) {
    const entries = Object.entries(group);
    if (entries.length < 2) throw new Error('A hreflang group needs at least two verified equivalents');
    for (const [locale, href] of entries) {
      if (!(locale in DOMAINS) || typeof href !== 'string') throw new Error('Invalid hreflang locale or URL');
      const url = new URL(href);
      if (url.origin !== DOMAINS[locale as Locale] || url.search || url.hash
        || url.username || url.password || normalizePath(url.pathname) !== url.pathname
        || url.href !== href) throw new Error('Hreflang URLs must be canonical URLs on the matching locale domain');
      const key = locale + ':' + url.pathname;
      if (index.has(key)) throw new Error('A page belongs to more than one hreflang group: ' + href);
      index.set(key, group);
    }
  }
  return (path: string, locale: Locale): HreflangGroup => {
    const normalized = normalizePath(path);
    const group = normalized && index.get(locale + ':' + normalized);
    return group ? { ...group } : {};
  };
}

export const getHreflangUrls = createHreflangLookup(groups);
