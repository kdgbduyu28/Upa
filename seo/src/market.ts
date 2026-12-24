// Reads the market figures the pages are built from, through the same public
// functions the web app calls. Requests are GETs, which PostgREST runs in a
// read-only transaction, so nothing here can write to the database.
import type { AreaRow, CompareRow, MarketCity, MarketKind, Snapshot } from '../../src/lib/api';

export const KINDS: MarketKind[] = ['condo', 'house', 'apartment', 'townhouse'];
/** -1 = any number of bedrooms, 3 = three or more; the same groups as the app. */
export const BEDS = [-1, 0, 1, 2, 3];
/** Fewest listings behind any figure: the same minimum market_compare and market_areas use. */
export const MIN_N = 5;

export type CityRent = { city: string; kind: MarketKind; beds: number } & Snapshot;
export type AreaRent = { city: string; kind: MarketKind; beds: number } & AreaRow;
export type Market = { cities: MarketCity[]; rents: CityRent[]; areas: AreaRent[] };

export type Rpc = <T>(fn: string, args?: Record<string, string | number>) => Promise<T>;
export type Settings = { url: string; key: string };

/** True for keys that are meant to be public. A secret or service-role key must never be used here. */
export function isPublicKey(key: string): boolean {
  if (key.startsWith('sb_publishable_')) return true;
  try {
    return JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).role === 'anon';
  } catch {
    return false;
  }
}

/** The public URL and key as Expo wrote them into the built app. */
export function settingsFromBundle(js: string): Settings | null {
  const url = js.match(/https:\/\/[a-z0-9]{20}\.supabase\.co/)?.[0];
  const key = (js.match(/sb_publishable_[\w-]{16,}|eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+/g) ?? []).find(isPublicKey);
  return url && key ? { url, key } : null;
}

export function connect({ url, key }: Settings, get: typeof fetch = fetch, retryMs = 2000): Rpc {
  if (!isPublicKey(key)) throw new Error('Refusing to run with a key that is not the public one');
  return async <T>(fn: string, args: Record<string, string | number> = {}) => {
    const query = new URLSearchParams(Object.entries(args).map(([k, v]) => [k, String(v)]));
    for (let attempt = 1; ; attempt++) {
      try {
        const res = await get(`${url}/rest/v1/rpc/${fn}?${query}`, {
          headers: { apikey: key }, signal: AbortSignal.timeout(20_000),
        });
        if (!res.ok) throw new Error(`${fn}: HTTP ${res.status}`);
        return (await res.json()) as T;
      } catch (e) {
        if (attempt === 3) throw e;
        await new Promise((r) => setTimeout(r, retryMs * attempt));
      }
    }
  };
}

/** Runs `job` over `items`, a few at a time to go easy on a free database. */
async function each<T, R>(items: T[], job: (item: T) => Promise<R>, width = 4): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += width) out.push(...(await Promise.all(items.slice(i, i + width).map(job))));
  return out;
}

export async function fetchMarket(rpc: Rpc): Promise<Market> {
  const cities = await rpc<MarketCity[]>('market_cities');
  const groups = KINDS.flatMap((kind) => BEDS.map((beds) => ({ kind, beds })));
  // One call per group says which cities have enough listings, so the per-city calls skip the rest.
  const enough = (await each(groups, async ({ kind, beds }) => {
    const rows = await rpc<CompareRow[]>('market_compare', { p_offer: 'rent', p_kind: kind, p_beds: beds, p_min_n: MIN_N });
    return rows.map((r) => ({ city: r.city_slug, kind, beds }));
  })).flat();

  const rents: CityRent[] = [];
  const areas: AreaRent[] = [];
  await each(enough, async (g) => {
    const args = { p_city: g.city, p_offer: 'rent', p_kind: g.kind, p_beds: g.beds };
    const [snapshot] = await rpc<Snapshot[]>('market_snapshot', args);
    if (snapshot) rents.push({ ...g, ...snapshot });
    for (const row of await rpc<AreaRow[]>('market_areas', { ...args, p_min_n: MIN_N })) areas.push({ ...g, ...row });
  });
  return { cities, rents, areas };
}
