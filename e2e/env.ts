// Where the browser tests' build is served and what it talks to: this machine
// only. Nothing listens at the Supabase address; the tests answer for it
// inside the browser (see fixtures.ts).
export const host = '127.0.0.1';
export const port = 4321;
export const appUrl = `http://${host}:${port}`;
export const supabaseUrl = `http://${host}:54399`;

// What the app is built with.
export const buildEnv = {
  EXPO_PUBLIC_SUPABASE_URL: supabaseUrl,
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'e2e-not-a-real-key',
};
