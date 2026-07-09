// Tiny static file server that mounts dist/ under a non-root sub-path,
// to mimic per-run playback. Usage: node tools/serve.mjs <port> <prefix> <dir>
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const port = parseInt(process.argv[2] || '8080');
const prefix = process.argv[3] || '/sub/path';
const dir = path.resolve(process.argv[4] || 'dist');

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.webm': 'video/webm', '.map': 'application/json',
};

const server = http.createServer((req, res) => {
  let url = decodeURIComponent(req.url.split('?')[0]);
  if (!url.startsWith(prefix)) { res.writeHead(404); res.end('outside prefix'); return; }
  let rel = url.slice(prefix.length) || '/';
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.join(dir, rel);
  if (!file.startsWith(dir)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});
server.listen(port, () => console.log(`serving ${dir} at http://localhost:${port}${prefix}/`));
