// Tiny static server for the trial. No framework, no database.
// Serves only /public and the two Three.js folders it needs, and accepts a small event log.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8443);
const HOST = process.env.HOST || '127.0.0.1'; // loopback only; a tunnel or adb reaches it from there
const TOKEN = process.env.P15_TOKEN || crypto.randomBytes(6).toString('hex');
// Automated tests set P15_LOG_FILE so that they never write to the headset log.
const LOG_FILE = process.env.P15_LOG_FILE || path.join(root, 'logs', 'device-events.jsonl');
const LOG_LIMIT_BYTES = 1_000_000;

const MOUNTS = [
  ['/vendor/three/', path.join(root, 'node_modules', 'three')],
  ['/', path.join(root, 'public')],
];
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.css': 'text/css' };

function resolveFile(urlPath) {
  const clean = decodeURIComponent(urlPath === '/' ? '/index.html' : urlPath);
  for (const [prefix, dir] of MOUNTS) {
    if (!clean.startsWith(prefix)) continue;
    const file = path.normalize(path.join(dir, clean.slice(prefix.length)));
    if (file.startsWith(dir + path.sep)) return file; // blocks ../ escapes
  }
  return null;
}

const server = http.createServer((req, res) => {
  // A malformed address (bad % escape, or not a URL at all) must not stop the server.
  let url;
  try {
    url = new URL(req.url, 'http://local');
    decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400).end('bad request');
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method === 'GET' && url.pathname === '/favicon.ico') { res.writeHead(204).end(); return; }
  if (req.method === 'GET' && url.pathname === '/health') { res.end('ok'); return; }

  if (req.method === 'POST' && url.pathname === '/log') {
    if (url.searchParams.get('t') !== TOKEN) { res.writeHead(403).end(); return; }
    let body = '';
    req.on('data', (chunk) => { body += chunk; if (body.length > 8192) req.destroy(); });
    req.on('end', () => {
      try {
        const entry = JSON.parse(body);
        const size = fs.existsSync(LOG_FILE) ? fs.statSync(LOG_FILE).size : 0;
        if (size < LOG_LIMIT_BYTES) fs.appendFileSync(LOG_FILE, JSON.stringify(entry) + '\n');
        res.writeHead(204).end();
      } catch { res.writeHead(400).end(); }
    });
    return;
  }

  if (req.method !== 'GET') { res.writeHead(405).end(); return; }
  const file = resolveFile(url.pathname);
  if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404).end('not found'); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
server.listen(PORT, HOST, () => {
  console.log(`P-15 trial server on http://${HOST}:${PORT}/?t=${TOKEN}`);
});
