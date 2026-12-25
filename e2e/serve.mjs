// Serves the test build on this machine, with the same fallback to index.html
// as Cloudflare Pages (public/_redirects).

import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { appUrl, host, port } from './env.ts';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '.build');
if (!existsSync(path.join(dir, 'index.html'))) throw new Error('No test build. Run: npm run test:e2e:build');

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
};

createServer((req, res) => {
  const { pathname } = new URL(req.url ?? '/', appUrl);
  const file = path.join(dir, path.normalize(decodeURIComponent(pathname)));
  const found = file.startsWith(dir + path.sep) && existsSync(file) && statSync(file).isFile();
  const serve = found ? file : path.join(dir, 'index.html');
  res.writeHead(200, { 'content-type': types[path.extname(serve)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
  createReadStream(serve).pipe(res);
}).listen(port, host, () => console.log(appUrl));
