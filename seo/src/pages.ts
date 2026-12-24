// Static HTML rent pages for search engines, written into the built web app.
//
// The app is a client-rendered single page, so crawlers see no figures. After
// `expo export`, this writes plain pages under dist/rent/ plus dist/sitemap.xml.
// It only adds files: Cloudflare Pages serves a real file before falling back
// to the app. Places with too few listings get no page.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MarketCity, MarketKind } from '../../src/lib/api';
import { BEDS_LABEL, php } from '../../src/lib/format';
import { BEDS, KINDS, MIN_N, type AreaRent, type CityRent, type Market } from './market';

export const SITE = 'https://upa-ph.pages.dev';
const SOURCE = 'https://www.dotproperty.com.ph/';
/** Fewest listings a place needs, over all its unit types, before it gets a page of its own. */
export const MIN_PAGE = 10;

const PLURAL: Record<MarketKind, string> = { condo: 'condos', house: 'houses', apartment: 'apartments', townhouse: 'townhouses' };

type Crumb = { name: string; path: string };
type Page = Crumb & {
  // path: "rent/makati/", always with the trailing slash Pages serves
  title: string; description: string; h1: string; lead: string; body: string;
  updated: string; appHref: string; ld: object[]; parents: Crumb[];
};
type Row = { kind: MarketKind; beds: number; n: number; median: number };

// ---- formatting

/** Text that is already escaped markup; everything else is escaped on output. */
class Html {
  constructor(readonly markup: string) {}
}
type Cell = string | Html;

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ENTITIES[c]);
const text = (c: Cell) => (c instanceof Html ? c.markup : escape(c));
const link = (label: string, href: string) => new Html(`<a href="${escape(href)}">${escape(label)}</a>`);

export const slugify = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const count = (n: number) => n.toLocaleString('en-PH');
const monthOf = (day: string) =>
  new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day.slice(0, 10)}T00:00:00Z`));
const dayOf = (day: string) =>
  new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));
const manilaDay = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date(iso));

/** "Condo, all sizes", "Condo, 1 BR" */
const unit = (r: Row) => `${r.kind[0].toUpperCase()}${r.kind.slice(1)}, ${r.beds < 0 ? 'all sizes' : BEDS_LABEL(r.beds)}`;
const appHref = (city: string, r: Row) => `/market?city=${city}&kind=${r.kind}&beds=${r.beds}`;

function table(caption: string, head: string[], rows: Cell[][]): string {
  if (!rows.length) return '';
  const th = head.map((h) => `<th scope="col">${escape(h)}</th>`).join('');
  const body = rows.map(([first, ...rest]) =>
    `<tr><th scope="row">${text(first)}</th>${rest.map((c) => `<td>${text(c)}</td>`).join('')}</tr>`).join('');
  return `<div class="t" role="region" tabindex="0" aria-label="${escape(caption)}"><table><caption>${escape(caption)}</caption>` +
    `<thead><tr>${th}</tr></thead><tbody>${body}</tbody></table></div>\n`;
}
const h2 = (s: string) => `<h2>${escape(s)}</h2>\n`;
const sourceNote = (note: string) =>
  `<p class="m">Source: public rental listings on ${link('Dot Property', SOURCE).markup}. ${escape(note)} ` +
  'These are asking prices, not what tenants end up paying. Reposts of the same unit are counted once, large markets are ' +
  `estimated from a sample of recent listings, and figures with fewer than ${MIN_N} listings are left out.</p>\n`;

// ---- structured data

/** JSON that is safe inside <script>: nothing in it can close the tag or open a comment. */
export const scriptJson = (o: unknown) =>
  JSON.stringify(o).replace(/[<>&\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

const dataset = (p: Page, place: string, covers: string, rows: Row[]) => ({
  '@type': 'Dataset', name: p.h1, description: p.description, url: `${SITE}/${p.path}`,
  dateModified: p.updated, temporalCoverage: covers, spatialCoverage: `${place}, Philippines`,
  isAccessibleForFree: true, isBasedOn: SOURCE,
  creator: { '@type': 'Organization', name: 'Upa', url: `${SITE}/` },
  variableMeasured: rows.map((r) => ({
    '@type': 'PropertyValue', name: `Median asking rent: ${unit(r)}`, value: Number(r.median), unitText: 'PHP per month',
  })),
});

const itemList = (pages: Page[]) => ({
  '@type': 'ItemList', numberOfItems: pages.length,
  itemListElement: pages.map((p, i) => ({ '@type': 'ListItem', position: i + 1, name: p.name, url: `${SITE}/${p.path}` })),
});

// ---- page shell

const CSS = `:root{color-scheme:light dark;--bg:#f7f4f0;--card:#fff;--text:#1f1a17;--muted:#665d56;--line:#e6dfd7;--link:#a63f24}
@media(prefers-color-scheme:dark){:root{--bg:#121010;--card:#1c1918;--text:#f3eeea;--muted:#a99f98;--line:#332d2a;--link:#f08a6c}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
header,main,footer{max-width:800px;margin:0 auto;padding:16px}
a{color:var(--link)}a:focus-visible,.t:focus-visible{outline:3px solid var(--link);outline-offset:2px}
.brand{font-size:24px;font-weight:800;text-decoration:none}
nav ol{list-style:none;display:flex;flex-wrap:wrap;margin:8px 0 0;padding:0;font-size:14px}
nav li+li::before{content:"/";margin:0 8px;color:var(--muted)}nav a{display:inline-block;padding:4px 0}
h1{font-size:28px;line-height:1.2;margin:0 0 12px}h2{font-size:20px;margin:32px 0 8px}
.lead{font-size:18px}.m,footer{font-size:14px;color:var(--muted)}
.t{overflow-x:auto;background:var(--card);border:1px solid var(--line);border-radius:12px;margin:12px 0}
table{border-collapse:collapse;width:100%;font-size:15px;font-variant-numeric:tabular-nums}
caption{text-align:left;padding:12px 12px 4px;font-weight:600}
th,td{text-align:left;padding:10px 12px;border-top:1px solid var(--line);vertical-align:top}
thead th{border-top:0;color:var(--muted);font-size:13px}tbody th{font-weight:600}
.app{display:inline-block;background:#a63f24;color:#fff;padding:12px 18px;border-radius:12px;font-weight:600;text-decoration:none}
`;

function render(p: Page): string {
  const trail = [{ name: 'Upa', path: '' }, ...p.parents, { name: p.name, path: p.path }];
  const crumbs = trail.slice(0, -1).map((c) => `<li>${link(c.name, `/${c.path}`).markup}</li>`).join('');
  const graph = [{
    '@type': 'BreadcrumbList',
    itemListElement: trail.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: `${SITE}/${c.path}` })),
  }, ...p.ld];
  const [title, description, url] = [p.title, p.description, `${SITE}/${p.path}`].map(escape);
  return `<!DOCTYPE html>
<html lang="en-PH">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${url}">
<meta property="og:site_name" content="Upa">
<meta property="og:type" content="website">
<meta property="og:locale" content="en_PH">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:image" content="${SITE}/og.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#A63F24">
<style>${CSS}</style>
<script type="application/ld+json">${scriptJson({ '@context': 'https://schema.org', '@graph': graph })}</script>
</head>
<body>
<header>
<a class="brand" href="/">Upa</a>
<nav aria-label="Breadcrumb"><ol>${crumbs}<li aria-current="page">${escape(p.name)}</li></ol></nav>
</header>
<main>
<h1>${escape(p.h1)}</h1>
<p class="lead">${escape(p.lead)}</p>
<p class="m">Data as of <time datetime="${p.updated}">${dayOf(p.updated)}</time></p>
<p><a class="app" href="${escape(p.appHref)}">Explore these rents in the app</a></p>
${p.body}</main>
<footer>Upa summarises public listings. It is not a broker and is not affiliated with Dot Property. ${link('Rent by city', '/rent/').markup}</footer>
</body>
</html>
`;
}

const NOT_FOUND = `<!DOCTYPE html>
<html lang="en-PH">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Rent page not found | Upa</title>
<style>${CSS}</style>
</head>
<body>
<main>
<h1>No rent page for this place</h1>
<p>It may not have enough listings right now. <a href="/rent/">See rent by city</a> or <a href="/">open the app</a>.</p>
</main>
</body>
</html>
`;

// ---- pages

const order = (a: Row, b: Row) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || BEDS.indexOf(a.beds) - BEDS.indexOf(b.beds);
/** Listings over all unit types; the "all sizes" rows already include the others. */
const total = (rows: Row[]) => rows.filter((r) => r.beds < 0).reduce((sum, r) => sum + r.n, 0);
/** The unit type with the most listings stands for the place. */
const headline = <R extends Row>(rows: R[]) => rows.filter((r) => r.beds < 0).reduce((a, b) => (b.n > a.n ? b : a));
const typical = (r: Row) => `${php(r.median)} a month`;

type Area = { name: string; slug: string; rows: AreaRent[] };

/** Neighbourhoods of a city that have enough listings for a page, most listings first. */
export function areasOf(city: MarketCity, all: AreaRent[]): Area[] {
  const byName = new Map<string, AreaRent[]>();
  for (const r of all) if (r.city === city.slug && r.n >= MIN_N) byName.set(r.area, [...(byName.get(r.area) ?? []), r]);
  // Listings that only name the city or region say nothing about a neighbourhood.
  const taken = new Set(['', 'metro-manila', city.slug, slugify(city.name), slugify(city.name.split('(')[0]), slugify(city.province)]);
  return [...byName]
    .map(([name, rows]) => ({ name: name.trim(), slug: slugify(name), rows: rows.sort(order) }))
    .filter((a) => total(a.rows) >= MIN_PAGE)
    .sort((a, b) => total(b.rows) - total(a.rows) || a.name.localeCompare(b.name))
    // Two spellings of one place would share an address: keep the one with more listings.
    .filter((a) => !taken.has(a.slug) && taken.add(a.slug));
}

function areaPage(city: MarketCity, area: Area, siblings: Area[], updated: string): Page {
  const top = headline(area.rows);
  const place = `${area.name}, ${city.name}`;
  const n = count(total(area.rows));
  const p: Page = {
    name: area.name, path: `rent/${city.slug}/${area.slug}/`, updated, appHref: appHref(city.slug, top),
    parents: [{ name: 'Rent', path: 'rent/' }, { name: city.name, path: `rent/${city.slug}/` }],
    title: `${place} Rent Prices, ${monthOf(updated)} | Upa`,
    description: `Typical ${top.kind} rent in ${place} is ${typical(top)}. Median asking rents by unit type from ${n} listings, as of ${dayOf(updated)}.`,
    h1: `Rent in ${place}`,
    lead: `Half of the ${count(top.n)} ${PLURAL[top.kind]} for rent in ${area.name} ask ${typical(top)} or less.`,
    body: h2('Typical rent by unit type') +
      table(`${area.name}, monthly asking rent of active listings`, ['Unit type', 'Median rent', 'Per m²', `Against ${city.name}`, 'Listings'],
        area.rows.map((r) => [unit(r), php(r.median), php(r.median_per_sqm), against(r.vs_city_pct), count(r.n)])) +
      sourceNote('Medians of the listings active now.') +
      h2(`Other neighbourhoods in ${city.name}`) +
      table('Most listings first', ['Neighbourhood', 'Unit type', 'Median rent', 'Listings'], siblings.filter((a) => a !== area).slice(0, 10).map((a) => areaRow(city, a))) +
      `<p>${link(`All rents in ${city.name}`, `/rent/${city.slug}/`).markup}</p>\n`,
    ld: [],
  };
  p.ld = [dataset(p, place, updated, area.rows)];
  return p;
}

function against(pct: number | null): string {
  if (pct == null) return '—';
  const v = Math.round(Number(pct));
  return v === 0 ? 'same' : `${Math.abs(v)}% ${v > 0 ? 'higher' : 'lower'}`;
}

function areaRow(city: MarketCity, a: Area): Cell[] {
  const top = headline(a.rows);
  return [link(a.name, `/rent/${city.slug}/${a.slug}/`), unit(top), php(top.median), count(top.n)];
}

type CityData = { city: MarketCity; rows: CityRent[]; areas: Area[]; updated: string };

const cityRow = ({ city, rows }: CityData): Cell[] => {
  const top = headline(rows);
  return [link(city.name, `/rent/${city.slug}/`), unit(top), php(top.median), count(top.n)];
};

function cityPage(d: CityData, all: CityData[]): Page {
  const { city, rows, areas, updated } = d;
  const top = headline(rows);
  const month = monthOf(top.month);
  const others = all.filter((o) => o !== d);
  const near = others.filter((o) => o.city.province === city.province);
  const p: Page = {
    name: city.name, path: `rent/${city.slug}/`, updated, appHref: appHref(city.slug, top),
    parents: [{ name: 'Rent', path: 'rent/' }],
    title: `${city.name} Rent Prices, ${month} | Upa`,
    description: `Typical ${top.kind} rent in ${city.name} is ${typical(top)}. Median asking rents by unit type from ${count(total(rows))} listings in ${month}.`,
    h1: `Rent in ${city.name}`,
    lead: `Half of the ${count(top.n)} ${PLURAL[top.kind]} for rent in ${city.name} in ${month} ask ${typical(top)} or less. ` +
      `The middle half ask ${php(top.p25)} to ${php(top.p75)}.`,
    body: h2('Typical rent by unit type') +
      table(`${city.name}, monthly asking rent, ${month}`, ['Unit type', 'Median rent', 'Middle half', 'Per m²', 'Listings'],
        rows.map((r) => [link(unit(r), appHref(city.slug, r)), php(r.median), `${php(r.p25)}–${php(r.p75)}`, php(r.median_per_sqm), count(r.n)])) +
      sourceNote(`Medians of the listings on the market in ${month}.`) +
      (areas.length ? h2(`Neighbourhoods in ${city.name}`) +
        table('Listings active now, most listings first', ['Neighbourhood', 'Unit type', 'Median rent', 'Listings'], areas.map((a) => areaRow(city, a))) : '') +
      (others.length ? h2(near.length ? `Nearby cities in ${city.province}` : 'Other cities') +
        table('Typical rent', ['City', 'Unit type', 'Median rent', 'Listings'], (near.length ? near : others).slice(0, 8).map(cityRow)) : ''),
    ld: [],
  };
  p.ld = [dataset(p, city.name, top.month.slice(0, 7), rows)];
  return p;
}

/** Every page, the index first. Throws when no place has enough listings. */
export function buildPages(m: Market): Page[] {
  const data: CityData[] = m.cities.flatMap((city) => {
    const enough = m.rents.filter((r) => r.city === city.slug && r.n >= MIN_N);
    // A unit type last seen in an earlier month would pass off an old figure as current.
    const month = enough.reduce((max, r) => (r.month > max ? r.month : max), '');
    const rows = enough.filter((r) => r.month === month).sort(order);
    const scraped = rows.find((r) => r.last_scraped)?.last_scraped;
    if (total(rows) < MIN_PAGE || !scraped) return [];
    return [{ city, rows, areas: areasOf(city, m.areas), updated: manilaDay(scraped) }];
  });
  if (!data.length) throw new Error('No city has enough listings for a page');

  const cities = data.map((d) => cityPage(d, data));
  const updated = cities.reduce((max, p) => (p.updated > max ? p.updated : max), '');
  const about = `Typical monthly rent in ${data.length} Philippine ${data.length === 1 ? 'city' : 'cities'} by unit type and neighbourhood, from public listings, as of ${dayOf(updated)}.`;
  const index: Page = {
    name: 'Rent', path: 'rent/', updated, appHref: '/market', parents: [],
    title: 'Rent Prices in the Philippines by City | Upa', description: about,
    h1: 'Rent prices in the Philippines', lead: about,
    body: table('Typical rent by city, for the unit type with the most listings', ['City', 'Unit type', 'Median rent', 'Listings'], data.map(cityRow)) +
      sourceNote('Medians of each city’s latest month.'),
    ld: [itemList(cities)],
  };
  return [index, ...data.flatMap((d, i) => [cities[i], ...d.areas.map((a) => areaPage(d.city, a, d.areas, d.updated))])];
}

/** lastmod is the date of the data on the page, not of the build. */
export function sitemap(pages: Pick<Page, 'path' | 'updated'>[]): string {
  const urls = [{ path: '', updated: pages[0].updated }, ...pages]
    .map((p) => `<url><loc>${escape(`${SITE}/${p.path}`)}</loc><lastmod>${p.updated}</lastmod></url>\n`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}</urlset>\n`;
}

/** Writes the pages and the sitemap into a finished web build. Returns the page count. */
export function writePages(m: Market, dist: string): number {
  const pages = buildPages(m);
  rmSync(join(dist, 'rent'), { recursive: true, force: true });
  for (const p of pages) {
    mkdirSync(join(dist, p.path), { recursive: true });
    writeFileSync(join(dist, p.path, 'index.html'), render(p));
  }
  // Pages uses the nearest 404.html, so a dropped place is a real 404 while every
  // other unknown path still opens the app (no 404.html at the root).
  writeFileSync(join(dist, 'rent', '404.html'), NOT_FOUND);
  writeFileSync(join(dist, 'sitemap.xml'), sitemap(pages));
  return pages.length;
}
