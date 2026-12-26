// Zero-dependency static server: node server.js  ->  http://localhost:3000
const http = require('http');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, 'public');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

http.createServer((req, res) => {
  const fail = code => { res.writeHead(code); res.end(String(code)); };
  if (req.url === '/health') return res.end('ok');
  let url;
  try { url = decodeURIComponent(req.url.split('?')[0]); } catch { return fail(400); }
  const file = path.join(root, url.endsWith('/') ? url + 'index.html' : url);
  if (!file.startsWith(root + path.sep)) return fail(403);
  fs.readFile(file, (err, data) => {
    if (err) return fail(404);
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}).listen(process.env.PORT || 3000, () => console.log(`Sudoku Online: http://localhost:${process.env.PORT || 3000}`));
