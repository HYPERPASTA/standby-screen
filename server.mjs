// Serves only the app folder, and only to this PC. Tailscale can pass it on to the phone.
import http from 'node:http'; import { readFile } from 'node:fs/promises';
const types = { 'index.html': 'text/html; charset=utf-8', 'style.css': 'text/css', 'app.js': 'text/javascript', 'music.js': 'text/javascript', 'soundcloud.js': 'text/javascript', 'lyrics.js': 'text/javascript', 'sw.js': 'text/javascript', 'manifest.json': 'application/manifest+json', 'icon.png': 'image/png' };
http.createServer(async (q, s) => {
  const name = new URL(q.url, 'http://x').pathname.slice(1) || 'index.html';
  if (!Object.hasOwn(types, name)) { s.writeHead(404); return s.end('Not found'); }
  s.writeHead(200, { 'Content-Type': types[name], 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
  s.end(await readFile(new URL('./app/' + name, import.meta.url)));
}).listen(8792, '127.0.0.1', () => console.log('StandBy: http://127.0.0.1:8792'));
