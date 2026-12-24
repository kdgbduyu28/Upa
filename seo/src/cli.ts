// npm run pages -- dist   → write the rent pages and sitemap.xml into a finished web build
//
// Uses EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY when they are
// set, otherwise the same public values from the app bundle in the build folder.
// UPA_PAGES_DATA=file.json builds from a saved file instead of the database (CI does this).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { connect, fetchMarket, settingsFromBundle, type Market, type Settings } from './market';
import { writePages } from './pages';

function settings(dist: string): Settings {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (url && key) return { url, key };
  const files = existsSync(dist) ? readdirSync(dist, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.js')) : [];
  const found = settingsFromBundle(files.map((f) => readFileSync(join(dist, f), 'utf8')).join('\n'));
  if (!found) throw new Error(`No public Supabase settings in the environment or in ${dist}`);
  return found;
}

async function main() {
  const dist = process.argv[2];
  if (!dist) throw new Error('Usage: npm run pages -- <build folder>');
  const file = process.env.UPA_PAGES_DATA;
  const market = file ? (JSON.parse(readFileSync(file, 'utf8')) as Market) : await fetchMarket(connect(settings(dist)));
  console.log(`pages: ${writePages(market, dist)} rent pages + sitemap.xml in ${dist}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
