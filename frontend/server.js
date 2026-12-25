// Small static server for local development of the room shell. Serves only the folders below.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

const MOUNTS = [
  ['/vendor/three/', path.join(here, 'node_modules', 'three')],
  ['/shared/', path.join(here, '..', 'shared')],
  ['/', path.join(here, 'public')],
];
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json' };

class BadRequest extends Error {}

// Turns a URL path into a file inside one of the mounted folders, or null if there is none.
// Throws BadRequest for a path that is not valid (for example a broken %-escape such as /%E0%A4%A).
function resolveFile(urlPath) {
  let clean;
  try {
    clean = decodeURIComponent(urlPath === '/' ? '/index.html' : urlPath);
  } catch {
    throw new BadRequest('malformed URL');
  }
  if (clean.includes('\0')) throw new BadRequest('malformed URL');
  for (const [prefix, dir] of MOUNTS) {
    if (!clean.startsWith(prefix)) continue;
    const base = path.resolve(dir);
    const file = path.resolve(base, clean.slice(prefix.length));
    if (file.startsWith(base + path.sep)) return file; // never leave the mounted folder
  }
  return null;
}

function handle(req, res) {
  let file = null;
  if (req.method === 'GET') {
    let pathname;
    try {
      pathname = new URL(req.url, 'http://local').pathname;
    } catch {
      throw new BadRequest('malformed URL');
    }
    file = resolveFile(pathname);
  }
  if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404).end('not found'); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
}

// A bad request must never stop the server: it gets 400 (bad URL) or 500 (anything unexpected).
export function createServer() {
  return http.createServer((req, res) => {
    try {
      handle(req, res);
    } catch (err) {
      const status = err instanceof BadRequest ? 400 : 500;
      if (!res.headersSent) res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(status === 400 ? 'bad request' : 'server error');
    }
  });
}

// Start listening only when run as a program (npm start), not when a test imports this file.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const PORT = Number(process.env.PORT || 8080);
  const HOST = process.env.HOST || '127.0.0.1';
  createServer().listen(PORT, HOST, () => console.log(`Room shell on http://${HOST}:${PORT}/`));
}
