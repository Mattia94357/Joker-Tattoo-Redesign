import { Helmet } from 'react-helmet-async';
import { useId, useLayoutEffect } from 'react';
import { useIsPresent } from 'framer-motion';
import { absoluteUrl, seoConfig } from '../../config/seo';
import { imageObjectSchema, organizationSchema, webPageSchema } from './structuredData';
import { reconcileSeoHead, releaseSeoHead, schemaHeadElements } from './reconcileSeoHead';
import type { SeoHeadElement } from './reconcileSeoHead';

type JsonLd = Record<string, unknown>;
type SEOProps = {
  title: string;
  description: string;
  path: string;
  image?: string;
  imageAlt?: string;
  type?: string;
  noindex?: boolean;
  preloadImage?: string;
  preloadImageSrcSet?: string;
  preloadImageSizes?: string;
  structuredData?: JsonLd | JsonLd[];
};

export function SEO({ title, description, path, image = seoConfig.defaultImage, imageAlt = seoConfig.defaultImageAlt, type = 'website', noindex = false, preloadImage, preloadImageSrcSet, preloadImageSizes, structuredData }: SEOProps) {
  const canonical = absoluteUrl(path.split('?')[0]);
  const socialImage = absoluteUrl(image);
  const owner = useId();
  const isPresent = useIsPresent();
  useLayoutEffect(() => {
    // Reading presence does not register an exit participant or change animation timing.
    if (!isPresent) return;
    // Match the existing generated 404 graph when its page supplies no explicit schemas.
    const schemas = structuredData ? (Array.isArray(structuredData) ? structuredData : [structuredData])
      : noindex ? [organizationSchema(), webPageSchema(path, title, description), imageObjectSchema()] : [];
    // Vite development serves the ungenerated HTML template; adopt its known SEO title.
    if (import.meta.env.DEV && !document.head.querySelector('[data-joker-seo="title"]')) {
      const titles = [...document.head.querySelectorAll('title')].filter(node => node.textContent === seoConfig.defaultTitle);
      if (titles.length === 1) titles[0].setAttribute('data-joker-seo', 'title');
    }
    const robots = noindex ? 'noindex, follow' : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';
    const named: Record<string, string> = {
      description, robots, googlebot: robots, author: seoConfig.businessName,
      'geo.region': 'TH-83', 'geo.placename': 'Patong, Phuket',
      ICBM: `${seoConfig.geo.latitude}, ${seoConfig.geo.longitude}`,
      'twitter:card': 'summary_large_image', 'twitter:title': title,
      'twitter:description': description, 'twitter:image': socialImage, 'twitter:image:alt': imageAlt,
    };
    const properties: Record<string, string> = {
      'og:type': type, 'og:title': title, 'og:description': description, 'og:url': canonical,
      'og:image': socialImage, 'og:image:secure_url': socialImage,
      'og:image:width': String(seoConfig.defaultImageWidth), 'og:image:height': String(seoConfig.defaultImageHeight),
      'og:image:alt': imageAlt, 'og:site_name': seoConfig.businessName, 'og:locale': seoConfig.defaultLocale,
    };
    const elements: SeoHeadElement[] = [
      { key: 'title', tag: 'title', text: title },
      { key: 'link:canonical', tag: 'link', attributes: { rel: 'canonical', href: canonical } },
      ...Object.entries(named).map(([name, content]): SeoHeadElement => ({ key: `meta:name:${name}`, tag: 'meta', attributes: { name, content } })),
      ...Object.entries(properties).map(([property, content]): SeoHeadElement => ({ key: `meta:property:${property}`, tag: 'meta', attributes: { property, content } })),
      ...schemaHeadElements(schemas),
    ];

    reconcileSeoHead(owner, elements);
    return () => releaseSeoHead(owner);
  }, [owner, isPresent, canonical, socialImage, title, description, type, noindex, imageAlt, path, structuredData]);

  return <Helmet>
    {preloadImage && <link rel="preload" as="image" href={preloadImage} imageSrcSet={preloadImageSrcSet} imageSizes={preloadImageSizes} fetchPriority="high" />}
  </Helmet>;
}
