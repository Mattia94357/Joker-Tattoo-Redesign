import rawSeo from './seo.json';

export function resolveSiteUrl(value: string | undefined, fallback = rawSeo.fallbackSiteUrl): string {
  const candidate = (value?.trim() || fallback.trim()).replace(/\/+$/, '');
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    throw new Error('SEO site URL must be an absolute HTTP(S) origin.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.origin !== candidate || /\s/.test(candidate) || [...candidate].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) {
    throw new Error('SEO site URL must be an HTTP(S) origin without credentials, paths, queries, fragments or internal whitespace.');
  }
  return candidate;
}

const siteUrl = resolveSiteUrl(import.meta.env.VITE_SITE_URL);
if (import.meta.env.PROD && siteUrl !== resolveSiteUrl(undefined)) {
  throw new Error('Production SEO site URL must match the configured production origin.');
}

export const seoConfig = {
  ...rawSeo,
  siteUrl,
  businessName: import.meta.env.VITE_BUSINESS_NAME || rawSeo.businessName,
};

export type SeoPageKey = keyof typeof seoConfig.pages;
export const absoluteUrl = (path: string) => `${seoConfig.siteUrl}${path.startsWith('/') ? path : `/${path}`}`;
