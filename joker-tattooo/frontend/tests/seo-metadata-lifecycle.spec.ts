import { expect, test, type Page } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import { readFile, writeFile, mkdir, mkdtemp, copyFile, rm, stat } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import seo from '../src/config/seo.json' with { type: 'json' };

test.setTimeout(120_000);
const root = fileURLToPath(new URL('../', import.meta.url));
const origin = 'https://jokertattoophuket.com';
const routes = ['/', '/gallery', '/why-joker', '/contact'];
const pages = Object.values(seo.pages);
const named = ['description', 'robots', 'googlebot', 'author', 'geo.region', 'geo.placename', 'ICBM', 'twitter:card', 'twitter:title', 'twitter:description', 'twitter:image', 'twitter:image:alt'];
const properties = ['og:type', 'og:title', 'og:description', 'og:url', 'og:image', 'og:image:secure_url', 'og:image:width', 'og:image:height', 'og:image:alt', 'og:site_name', 'og:locale'];
let server: Server;
let base: string;

test.beforeAll(async () => {
  const dist = path.join(root, 'dist');
  const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.xml': 'application/xml', '.txt': 'text/plain', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.avif': 'image/avif', '.svg': 'image/svg+xml', '.mp4': 'video/mp4' };
  server = createServer(async (request, response) => {
    if (!['GET', 'HEAD'].includes(request.method || '')) { response.writeHead(405).end(); return; }
    const pathname = new URL(request.url!, 'http://localhost').pathname;
    if (pathname === '/what-we-do') { response.writeHead(308, { Location: '/why-joker' }).end(); return; }
    let file = path.resolve(dist, `.${decodeURIComponent(pathname)}`);
    if (file !== dist && !file.startsWith(`${dist}${path.sep}`)) { response.writeHead(403).end(); return; }
    let status = 200;
    try { if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html'); }
    catch { file = path.join(dist, '404.html'); status = 404; }
    try { response.writeHead(status, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' }).end(await readFile(file)); }
    catch { response.writeHead(404).end(); }
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
test.afterAll(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });

async function assertMetadata(page: Page, route: string) {
  const config = pages.find(p => p.path === route)!;
  await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute('href', origin + route);
  const result = await page.evaluate(({ named, properties }) => {
    const schemas = [...document.querySelectorAll<HTMLScriptElement>('script[type="application/ld+json"]')].map(e => JSON.parse(e.textContent!));
    return {
      titles: [...document.querySelectorAll('title')].map(e => e.textContent),
      canonicals: [...document.querySelectorAll('link[rel="canonical"]')].map(e => e.getAttribute('href')),
      named: Object.fromEntries(named.map(name => [name, [...document.querySelectorAll<HTMLMetaElement>(`meta[name="${name}"]`)].map(e => e.content)])),
      properties: Object.fromEntries(properties.map(name => [name, [...document.querySelectorAll<HTMLMetaElement>(`meta[property="${name}"]`)].map(e => e.content)])),
      outside: document.body.querySelectorAll('[data-joker-seo],title,link[rel="canonical"],meta[name="description"],script[type="application/ld+json"]').length,
      scripts: document.head.querySelectorAll('script[type="application/ld+json"]').length,
      schemas,
      keys: [...document.head.querySelectorAll('[data-joker-seo]')].map(e => e.getAttribute('data-joker-seo')),
    };
  }, { named, properties });
  expect(result.titles).toEqual([config.title]);
  expect(result.canonicals).toEqual([origin + route]);
  expect(result.named.description).toEqual([config.description]);
  for (const values of [...Object.values(result.named), ...Object.values(result.properties)]) expect(values).toHaveLength(1);
  expect(result.properties['og:url']).toEqual([origin + route]);
  expect(result.properties['og:image']).toEqual([origin + seo.defaultImage]);
  expect(result.properties['og:image:secure_url']).toEqual([origin + seo.defaultImage]);
  expect(result.named['twitter:image']).toEqual([origin + seo.defaultImage]);
  expect(result.properties['og:title']).toEqual([config.title]);
  expect(result.properties['og:description']).toEqual([config.description]);
  expect(result.named.robots).toEqual([route === '/404' ? 'noindex, follow' : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1']);
  expect(result.named.googlebot).toEqual(result.named.robots);
  expect(result.outside).toBe(0);
  expect(new Set(result.keys).size).toBe(result.keys.length);
  expect(result.scripts).toBe(route === '/404' ? 3 : route === '/gallery' ? 4 : 5);
  const types = result.schemas.flatMap(s => [].concat(s['@type']));
  const expectedTypes = ['Organization', 'WebPage', 'ImageObject',
    ...(route === '/' || route === '/contact' ? ['TattooParlor', 'LocalBusiness'] : []),
    ...(route === '/' ? ['WebSite'] : []), ...(routes.includes(route) && route !== '/' ? ['BreadcrumbList'] : []),
    ...(route === '/why-joker' ? ['FAQPage'] : [])];
  expect([...types].sort()).toEqual(expectedTypes.sort());
  const ids = result.schemas.map(s => s['@id']).filter(Boolean);
  expect(new Set(ids).size).toBe(ids.length);
  expect(result.schemas.find(s => s['@type'] === 'WebPage').url).toBe(origin + route);
  const urls: string[] = [];
  const walk = (value: unknown) => {
    if (typeof value === 'string' && /^\s*https?:/.test(value)) urls.push(value);
    else if (value && typeof value === 'object') Object.values(value).forEach(walk);
  };
  walk(result);
  for (const url of urls) { expect(url).toBe(url.trim()); expect(/\s/.test(url)).toBe(false); }
  expect(JSON.stringify(result)).not.toMatch(/joker-tattoo-redesign\.vercel\.app|jokertattoopatong\.vercel\.app|jokertattoopatong\.com/);
  return result;
}

for (const route of routes) {
  test(`HTTP, no-JavaScript metadata, adoption and refresh: ${route}`, async ({ browser, request }) => {
    const response = await request.get(base + route);
    expect(response.status()).toBe(200);
    const html = await response.text();
    const context = await browser.newContext({ javaScriptEnabled: false });
    const inert = await context.newPage();
    await inert.goto(base + route);
    await assertMetadata(inert, route);
    expect(await inert.locator('[data-prerendered="true"]').count()).toBe(1);
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', e => { if (e.type() === 'error') errors.push(e.text()); });
    // Pause only the application module so the actual server-owned nodes can be identified.
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/assets/index-*.js', async route => { await gate; await route.continue(); });
    await page.goto(base + route, { waitUntil: 'commit' });
    await expect(page.locator('head [data-joker-seo="link:canonical"]')).toHaveCount(1);
    const before = await page.evaluate(() => {
      const nodes = [...document.head.querySelectorAll('[data-joker-seo]')];
      (window as unknown as { originalSeoNodes: Element[] }).originalSeoNodes = nodes;
      return { keys: nodes.map(e => e.getAttribute('data-joker-seo')), preload: [...document.head.querySelectorAll('link[rel="preload"]')].map(e => e.outerHTML) };
    });
    release();
    await page.locator('#root main').waitFor();
    await assertMetadata(page, route);
    expect(await page.evaluate(() => (window as unknown as { originalSeoNodes: Element[] }).originalSeoNodes.every(e => e.isConnected && e.parentElement === document.head))).toBe(true);
    const preloads = await page.locator('head link[rel="preload"]').evaluateAll(a => a.map(e => e.outerHTML));
    for (const preload of before.preload) expect(preloads).toContain(preload);
    expect(html).toContain('data-joker-seo="title"');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#root main').waitFor();
    await assertMetadata(page, route);
    expect(errors).toEqual([]);
    await context.close(); await page.close();
  });
}

for (const width of [390, 1440]) {
  test(`all landing/destination pairs, history and language at ${width}px`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', e => { if (e.type() === 'error') errors.push(e.text()); });
    for (const landing of routes) {
      await page.goto(base + landing, { waitUntil: 'domcontentloaded' });
      await page.locator('#root main').waitFor();
      await assertMetadata(page, landing);
      for (const destination of routes.filter(r => r !== landing)) {
        // DOM click uses the existing React link handler without altering routing or animation.
        await page.locator(`.site-header a[href="${destination}"]`).first().evaluate((link: HTMLAnchorElement) => link.click());
        await expect(page).toHaveURL(base + destination);
        await assertMetadata(page, destination);
        await page.goBack(); await expect(page).toHaveURL(base + landing); await assertMetadata(page, landing);
        await page.goForward(); await expect(page).toHaveURL(base + destination); await assertMetadata(page, destination);
        await page.goBack(); await expect(page).toHaveURL(base + landing); await assertMetadata(page, landing);
      }
      await page.getByRole('button', { name: /Passa all/ }).first().click();
      await expect(page.locator('html')).toHaveAttribute('lang', 'it');
      const italian = await assertMetadata(page, landing);
      if (landing === '/why-joker') expect(italian.schemas.find(s => s['@type'] === 'FAQPage').mainEntity[0].name).toBe('Come posso raggiungere Joker Tattoo a Patong?');
      await page.getByRole('button', { name: /Switch to English/i }).first().click();
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      const english = await assertMetadata(page, landing);
      if (landing === '/why-joker') expect(english.schemas.find(s => s['@type'] === 'FAQPage').mainEntity[0].name).toBe('How do I get to Joker Tattoo in Patong?');
    }
    expect(errors).toEqual([]);
  });
}

test('rapid navigation, no transient canonical duplication, 404 and no idle writes', async ({ page, request }) => {
  await page.goto(base, { waitUntil: 'domcontentloaded' }); await page.locator('#root main').waitFor();
  await page.evaluate(() => {
    const state = { badCanonicalCounts: [] as number[], writes: 0 };
    const observer = new MutationObserver(records => {
      state.writes += records.filter(r => (r.target instanceof Element ? r.target : r.target.parentElement)?.closest('[data-joker-seo]')).length;
      const count = document.querySelectorAll('link[rel="canonical"]').length;
      if (count !== 1) state.badCanonicalCounts.push(count);
    });
    observer.observe(document.head, { subtree: true, childList: true, attributes: true, characterData: true });
    (window as unknown as { seoObservation: typeof state; stopSeoObservation: () => void }).seoObservation = state;
    (window as unknown as { stopSeoObservation: () => void }).stopSeoObservation = () => observer.disconnect();
  });
  for (const route of ['/gallery', '/contact', '/why-joker', '/', '/contact', '/gallery']) {
    await page.locator(`.site-header a[href="${route}"]`).first().evaluate((e: HTMLAnchorElement) => e.click());
    await expect(page).toHaveURL(base + route); await assertMetadata(page, route);
  }
  await page.waitForTimeout(500);
  const before = await page.evaluate(() => (window as unknown as { seoObservation: { writes: number } }).seoObservation.writes);
  await page.waitForTimeout(700);
  const observed = await page.evaluate(() => (window as unknown as { seoObservation: { writes: number; badCanonicalCounts: number[] } }).seoObservation);
  expect(observed.badCanonicalCounts).toEqual([]); expect(observed.writes).toBe(before);
  await page.evaluate(() => (window as unknown as { stopSeoObservation: () => void }).stopSeoObservation());
  const notFound = await request.get(base + '/missing-seo-test-page'); expect(notFound.status()).toBe(404);
  await page.goto(base + '/missing-seo-test-page', { waitUntil: 'domcontentloaded' }); await page.locator('#root main').waitFor();
  await assertMetadata(page, '/404'); await page.reload(); await assertMetadata(page, '/404');
  await page.locator('a[href="/gallery"]').first().evaluate((e: HTMLAnchorElement) => e.click());
  await expect(page).toHaveURL(base + '/gallery'); await assertMetadata(page, '/gallery');
  await page.goBack(); await expect(page).toHaveURL(base + '/missing-seo-test-page'); await assertMetadata(page, '/404');
});

async function bundle(entry: string, override?: string): Promise<string> {
  const output = await build({ configFile: false, root, logLevel: 'silent',
    define: { 'import.meta.env.VITE_SITE_URL': override === undefined ? 'undefined' : JSON.stringify(override) },
    build: { write: false, minify: false, lib: { entry, formats: ['es'] } } });
  const chunk = (Array.isArray(output) ? output[0] : output).output.find(part => part.type === 'chunk');
  if (!chunk || chunk.type !== 'chunk') throw new Error('Missing test bundle');
  return chunk.code;
}

test('both real URL readers: all whitespace/fallback cases and malformed origins', async () => {
  const code = await bundle(path.join(root, 'src/config/seo.ts'));
  const client = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
  const fixture = await mkdtemp(path.join(tmpdir(), 'joker-seo-url-'));
  if (path.dirname(fixture) !== tmpdir() || !path.basename(fixture).startsWith('joker-seo-url-')) throw new Error('Unexpected URL fixture directory');
  try {
    await mkdir(path.join(fixture, 'src/config'), { recursive: true }); await mkdir(path.join(fixture, 'src/data'), { recursive: true }); await mkdir(path.join(fixture, 'dist'));
    await copyFile(path.join(root, 'src/config/seo.json'), path.join(fixture, 'src/config/seo.json'));
    await copyFile(path.join(root, 'src/data/faq.json'), path.join(fixture, 'src/data/faq.json'));
    const template = await readFile(path.join(root, 'index.html'), 'utf8');
    const variants: Array<[string, string | undefined]> = [['clean', origin], ['leading TAB', '\t' + origin], ['spaces', '  ' + origin + '  '], ['newline', origin + '\n'], ['empty', ''], ['whitespace only', ' \t\n '], ['fallback', undefined], ['trailing slashes', origin + '///']];
    for (const [name, value] of variants) {
      expect(client.resolveSiteUrl(value), name).toBe(origin);
      const env: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: 'production' }; delete env.VITE_SITE_URL;
      if (value !== undefined) env.VITE_SITE_URL = value;
      await writeFile(path.join(fixture, 'dist/index.html'), template);
      const result = spawnSync(process.execPath, [path.join(root, 'scripts/generate-seo.mjs')], { cwd: fixture, env, encoding: 'utf8', timeout: 20000 });
      expect(result.status, name + result.stderr).toBe(0);
      for (const route of routes) {
        const html = await readFile(path.join(fixture, 'dist', route === '/' ? 'index.html' : route.slice(1) + '/index.html'), 'utf8');
        expect([...html.matchAll(/rel="canonical" href="([^"]+)"/g)].map(m => m[1]), name).toEqual([origin + route]);
        expect(html).not.toMatch(/(?:href|content)="\s+https?:/);
        expect(html).not.toMatch(/\\t|\\nhttps/);
      }
      expect(await readFile(path.join(fixture, 'dist/robots.txt'), 'utf8')).toBe('User-agent: *\nAllow: /\n\nSitemap: ' + origin + '/sitemap.xml\n');
      const xml = await readFile(path.join(fixture, 'dist/sitemap.xml'), 'utf8');
      expect([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1])).toEqual(routes.map(r => origin + r));
      const llms = await readFile(path.join(fixture, 'dist/llms.txt'), 'utf8');
      expect([...llms.matchAll(/\]\(([^)]+)\)/g)].map(m => m[1])).toEqual(routes.map(r => origin + r));
    }
    for (const value of ['not a URL', origin + '/unexpected', origin + '?query=1', origin + '#fragment', 'https://user:secret@jokertattoophuket.com', 'javascript:alert(1)', 'https://joker tattoo.com', 'https:///jokertattoophuket.com']) {
      expect(() => client.resolveSiteUrl(value)).toThrow(/SEO site URL/);
      await writeFile(path.join(fixture, 'dist/index.html'), template);
      const result = spawnSync(process.execPath, [path.join(root, 'scripts/generate-seo.mjs')], { cwd: fixture, env: { ...process.env, VITE_SITE_URL: value }, encoding: 'utf8', timeout: 20000 });
      expect(result.status).not.toBe(0); expect(result.stderr).toContain('SEO site URL');
    }
    const wrongOrigin = await bundle(path.join(root, 'src/config/seo.ts'), 'https://joker-tattoo-redesign.vercel.app');
    await expect(import('data:text/javascript;base64,' + Buffer.from(wrongOrigin).toString('base64'))).rejects.toThrow('Production SEO site URL must match');
    const wrongBuild = spawnSync(process.execPath, [path.join(root, 'scripts/generate-seo.mjs')], { cwd: fixture, env: { ...process.env, VITE_SITE_URL: 'https://joker-tattoo-redesign.vercel.app' }, encoding: 'utf8', timeout: 20000 });
    expect(wrongBuild.status).not.toBe(0); expect(wrongBuild.stderr).toContain('Production SEO site URL must match');
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});

test('reconciler preserves unrelated nodes, distinct anonymous entities and idempotence', async ({ page }) => {
  const code = await bundle(path.join(root, 'src/components/seo/reconcileSeoHead.ts'));
  await page.goto('about:blank');
  const result = await page.evaluate(async code => {
    const { reconcileSeoHead, releaseSeoHead, schemaHeadElements } = await import('data:text/javascript;base64,' + btoa(code));
    const unrelated = document.createElement('meta'); unrelated.name = 'unrelated-test'; unrelated.content = 'keep'; document.head.appendChild(unrelated);
    const scripts = schemaHeadElements([{ '@type': 'Thing', name: 'one' }, { '@type': 'Thing', name: 'two' }]);
    const desired = [{ key: 'title', tag: 'title', text: 'Ownership test' }, ...scripts];
    const first = reconcileSeoHead('first', desired);
    const nodes = [...document.head.querySelectorAll('[data-joker-seo]')];
    const second = reconcileSeoHead('second', desired); releaseSeoHead('first');
    return { first, second, unrelatedPreserved: unrelated.isConnected && unrelated.content === 'keep', reused: nodes.every(n => n.isConnected), schemaNames: [...document.head.querySelectorAll('script[type="application/ld+json"]')].map(n => JSON.parse(n.textContent!).name) };
  }, code);
  expect(result.first).toBeGreaterThan(0); expect(result.second).toBe(0);
  expect(result.unrelatedPreserved).toBe(true); expect(result.reused).toBe(true); expect(result.schemaNames).toEqual(['one', 'two']);
});

test('development Strict Mode: exact metadata and repeated updates', async ({ page }) => {
  const dev = process.env.SEO_DEV_ORIGIN || 'http://127.0.0.1:5173';
  for (const route of [...routes, '/why-joker', '/gallery', '/']) {
    await page.goto(dev + route, { waitUntil: 'domcontentloaded' }); await page.locator('#root main').waitFor();
    await assertMetadata(page, route);
  }
  for (const route of ['/gallery', '/contact', '/why-joker', '/', '/why-joker']) {
    await page.locator(`.site-header a[href="${route}"]`).first().evaluate((e: HTMLAnchorElement) => e.click());
    await expect(page).toHaveURL(dev + route); await assertMetadata(page, route);
  }
  await page.goBack(); await expect(page).toHaveURL(dev + '/'); await assertMetadata(page, '/');
  await page.goForward(); await expect(page).toHaveURL(dev + '/why-joker'); await assertMetadata(page, '/why-joker');
  await page.getByRole('button', { name: /Passa all/ }).first().click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'it');
  const italian = await assertMetadata(page, '/why-joker');
  expect(italian.schemas.find(s => s['@type'] === 'FAQPage').mainEntity[0].name).toBe('Come posso raggiungere Joker Tattoo a Patong?');
  await page.getByRole('button', { name: /Switch to English/i }).first().click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  const english = await assertMetadata(page, '/why-joker');
  expect(english.schemas.find(s => s['@type'] === 'FAQPage').mainEntity[0].name).toBe('How do I get to Joker Tattoo in Patong?');
});

test('independent checks beyond the four baseline failures', async ({ page }) => {
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.locator('.safety-section').scrollIntoViewIfNeeded();
  await expect.poll(() => page.locator('.safety-section__visual img').evaluate((e: HTMLImageElement) => e.complete && e.naturalWidth > 0)).toBe(true);
  await page.goto(base + '/what-we-do'); await expect(page).toHaveURL(base + '/why-joker');
  await expect(page.locator('.service-hero__media picture img')).toHaveCount(1);
  for (const selector of ['.services', '.premium-faq', '.booking-cta']) await expect(page.locator(selector)).toHaveCount(1);
  for (const selector of ['.consultation-section', '.safety-section', '.reviews-section', '.premium-faq__cta']) await expect(page.locator(selector)).toHaveCount(0);
  await page.goto(base + '/gallery');
  await expect(page.locator('.masonry')).toHaveCount(1); await expect(page.locator('.gallery-cta')).toHaveCount(1);
  await expect(page.locator('.safety-section,.reviews-section,.booking-cta')).toHaveCount(0);
  await page.goto(base + '/contact');
  await expect(page.locator('.contact-map')).toHaveCount(1); await expect(page.locator('.contact-booking-card')).toHaveCount(1);
  await expect(page.locator('.safety-section,.reviews-section,.booking-cta')).toHaveCount(0);
  await page.getByRole('button', { name: /Passa all/ }).first().click(); await expect(page.locator('html')).toHaveAttribute('lang', 'it');
  await expect(page.locator('h1')).toHaveText('Creiamo insiemeil tuo prossimo tatuaggio.');
  await expect(page.locator('a[href^="https://wa.me/"]').first()).toHaveAttribute('target', '_blank');
  await expect(page.locator('a[href^="https://maps.app.goo.gl/"]').first()).toHaveAttribute('target', '_blank');
});
