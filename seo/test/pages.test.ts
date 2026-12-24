import { existsSync, globSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as cheerio from 'cheerio';
import { beforeAll, describe, expect, it } from 'vitest';
import { connect, fetchMarket, isPublicKey, settingsFromBundle, type Market, type Rpc } from '../src/market';
import { buildPages, scriptJson, SITE, sitemap, slugify, writePages } from '../src/pages';
import fixture from './fixture.json';

const market = fixture as unknown as Market;
const jwt = (role: string) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.c2ln`;

describe('pages', () => {
  let dist = '';
  let files: string[] = [];
  const read = (path: string) => readFileSync(join(dist, path), 'utf8');

  beforeAll(() => {
    dist = mkdtempSync(join(tmpdir(), 'upa-pages-'));
    writeFileSync(join(dist, 'index.html'), 'the app');
    writePages(market, dist);
    files = globSync('rent/**/index.html', { cwd: dist }).sort();
  });

  it('gives a page only to places with enough listings', () => {
    expect(files).toEqual([
      'rent/cebu-city/index.html',
      'rent/index.html',
      'rent/makati/img-src-x-onerror-alert-1-co-script/index.html',
      'rent/makati/index.html',
      'rent/makati/salcedo-village/index.html',
      'rent/taguig/index.html',
      'rent/taguig/mckinley-hill/index.html',
    ]);
  });

  it('makes every page complete, unique and linked to pages that exist', () => {
    const titles = new Set<string>();
    const descriptions = new Set<string>();
    for (const f of files) {
      const $ = cheerio.load(read(f));
      const url = `${SITE}/${f.replace('index.html', '')}`;
      expect($('link[rel=canonical]').attr('href')).toBe(url);
      expect($('meta[property="og:url"]').attr('content')).toBe(url);
      expect($('h1')).toHaveLength(1);
      expect($('script')).toHaveLength(1);
      expect($('img')).toHaveLength(0);
      titles.add($('title').text());
      descriptions.add($('meta[name=description]').attr('content')!);
      for (const a of $('a').toArray()) {
        const href = $(a).attr('href')!;
        if (href.startsWith('/rent/')) expect(existsSync(join(dist, href, 'index.html')), href).toBe(true);
        else expect(href).toMatch(/^(\/|\/market(\?city=.*)?|https:\/\/www\.dotproperty\.com\.ph\/)$/);
      }
    }
    expect(titles.size).toBe(files.length);
    expect(descriptions.size).toBe(files.length);
  });

  it('shows rent, sample size and date, and leaves out thin or old figures', () => {
    const text = cheerio.load(read('rent/makati/index.html'))('main').text();
    for (const s of ['₱52,000', '₱41,000', '₱180,000', '100', 'December 2026', 'December 21, 2026', 'Dot Property']) expect(text).toContain(s);
    expect(text).not.toContain('₱99,999'); // 4 listings
    expect(text).not.toContain('₱77,777'); // last seen in October
    expect(text).not.toContain('Bel-Air'); // 7 listings
    expect(text).toContain('Nearby cities in Metro Manila');
    expect(cheerio.load(read('rent/cebu-city/index.html'))('main').text()).toContain('Other cities');
    expect(cheerio.load(read('rent/makati/salcedo-village/index.html'))('main').text()).toContain('15% higher');
  });

  it('describes figures as a dataset, never as an offer or a rating', () => {
    for (const f of files) {
      const graph = JSON.parse(cheerio.load(read(f))('script').text())['@graph'] as Record<string, unknown>[];
      expect(graph.map((g) => g['@type'])).toEqual(['BreadcrumbList', f === 'rent/index.html' ? 'ItemList' : 'Dataset']);
      expect(read(f)).not.toMatch(/"(Offer|AggregateOffer|Product|AggregateRating|Review)"/);
    }
  });

  it('lists every page and the app in the sitemap with the date of the data', () => {
    const $ = cheerio.load(read('sitemap.xml'), { xml: true });
    expect($('url')).toHaveLength(files.length + 1);
    expect($('loc').toArray().map((e) => $(e).text())).toContain(`${SITE}/rent/makati/salcedo-village/`);
    expect(new Set($('lastmod').toArray().map((e) => $(e).text()))).toEqual(new Set(['2026-12-21'])); // Manila day
    expect(sitemap([{ path: 'a&b/', updated: '2026-12-21' }])).toContain('a&amp;b/');
  });

  it('leaves the app and its fallback alone', () => {
    expect(read('index.html')).toBe('the app');
    expect(existsSync(join(dist, '404.html'))).toBe(false); // one at the root would turn the fallback off
    expect(read('rent/404.html')).toContain('content="noindex"');
  });

  it('fails when there is nothing to publish', () => {
    expect(() => buildPages({ cities: market.cities, rents: [], areas: [] })).toThrow('enough listings');
  });

  it('escapes and slugs safely', () => {
    const raw = scriptJson({ name: '</script><!--\u2028&' });
    expect(raw).not.toMatch(/[<>&\u2028]/);
    expect(JSON.parse(raw).name).toBe('</script><!--\u2028&');
    expect(slugify('Parañaque (Aseana)')).toBe('paranaque-aseana');
  });
});

describe('market data', () => {
  it('asks for details only where a city has enough listings', async () => {
    const calls: string[] = [];
    const rpc = (async (fn: string, args: Record<string, string | number> = {}) => {
      calls.push(fn);
      if (fn === 'market_cities') return market.cities;
      if (fn === 'market_compare') return args.p_kind === 'condo' && args.p_beds === -1 ? [{ city_slug: 'makati' }] : [];
      expect(args).toMatchObject({ p_city: 'makati', p_offer: 'rent', p_kind: 'condo', p_beds: -1 });
      return fn === 'market_snapshot' ? [{ n: 100, median: 52000 }] : [{ area: 'Bel-Air', n: 7 }];
    }) as Rpc;
    const m = await fetchMarket(rpc);
    expect(m.rents).toEqual([{ city: 'makati', kind: 'condo', beds: -1, n: 100, median: 52000 }]);
    expect(m.areas).toEqual([{ city: 'makati', kind: 'condo', beds: -1, area: 'Bel-Air', n: 7 }]);
    expect(calls.filter((c) => c === 'market_snapshot')).toHaveLength(1);
  });

  it('reads with GET, retries, then gives up', async () => {
    const seen: [string, RequestInit | undefined][] = [];
    let status = 500;
    const get = (async (url: string, init?: RequestInit) => {
      seen.push([url, init]);
      const res = new Response('[]', { status });
      status = 200;
      return res;
    }) as typeof fetch;
    const settings = { url: 'https://example.test', key: jwt('anon') };
    expect(await connect(settings, get, 0)('market_areas', { p_city: 'makati', p_beds: -1 })).toEqual([]);
    expect(seen).toHaveLength(2);
    expect(seen[1][0]).toBe('https://example.test/rest/v1/rpc/market_areas?p_city=makati&p_beds=-1');
    expect(seen[1][1]?.method).toBeUndefined();
    const down = (async () => new Response('', { status: 503 })) as typeof fetch;
    await expect(connect(settings, down, 0)('market_cities')).rejects.toThrow('HTTP 503');
  });

  it('uses only public keys', () => {
    expect(isPublicKey(jwt('anon'))).toBe(true);
    expect(isPublicKey(jwt('service_role'))).toBe(false);
    expect(isPublicKey('sb_secret_abcdefghijklmnop')).toBe(false);
    expect(() => connect({ url: 'https://example.test', key: jwt('service_role') })).toThrow('public');
    const url = `https://${'a'.repeat(20)}.supabase.co`;
    const key = 'sb_publishable_abcdefghijklmnopqrst';
    expect(settingsFromBundle(`x="${url}",y="${jwt('service_role')}",z="${key}"`)).toEqual({ url, key });
    expect(settingsFromBundle('nothing here')).toBeNull();
  });
});
