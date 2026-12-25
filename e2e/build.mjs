// Builds the web app into e2e/.build, pointed at nothing real, and refuses a
// build that still names the live project.
//
//   npm run test:e2e:build

import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildEnv } from './env.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(here);
const out = path.join(here, '.build');

// The live project's host, from the content security policy, so this check follows it.
const live = readFileSync(path.join(root, 'public/_headers'), 'utf8').match(/[a-z0-9-]+\.supabase\.co/)?.[0];
if (!live) throw new Error('e2e/build.mjs: no Supabase host in public/_headers to check the build against.');

// Nothing EXPO_PUBLIC_ from the shell, and no .env file: only buildEnv.
const inherited = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('EXPO_PUBLIC_')));
const env = { ...inherited, ...buildEnv, EXPO_NO_DOTENV: '1', EXPO_NO_TELEMETRY: '1', CI: '1' };

// --clear: a cached bundle could carry another build's settings.
const built = spawnSync('npx', ['expo', 'export', '--platform', 'web', '--output-dir', out, '--clear'], {
  cwd: root,
  env,
  stdio: ['ignore', 'inherit', 'inherit'],
});
if (built.status !== 0) process.exit(built.status ?? 1);

const code = readdirSync(out, { recursive: true, encoding: 'utf8' })
  .filter((f) => /\.(js|html)$/.test(f))
  .map((f) => readFileSync(path.join(out, f), 'utf8'));
if (code.some((c) => c.includes(live))) throw new Error(`The test build names the live host ${live}. Not usable for tests.`);
if (!code.some((c) => c.includes(buildEnv.EXPO_PUBLIC_SUPABASE_URL))) {
  throw new Error('The test build does not use the test Supabase address.');
}
