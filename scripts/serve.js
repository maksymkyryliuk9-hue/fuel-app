// Local stand-in for Vercel: serves dist/ and runs api/*.js with Vercel-style req/res helpers.
// Usage: npm run build && node scripts/serve.js [port]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] || process.env.PORT || 8787);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };

function vercelRes(res) {
  res.status = (c) => ((res.statusCode = c), res);
  res.json = (o) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(o));
  };
  return res;
}

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/api/')) {
      const name = url.pathname.slice(5).replace(/[^a-z-]/g, '');
      const file = path.join(root, 'api', name + '.js');
      if (!fs.existsSync(file)) return vercelRes(res).status(404).json({ error: 'not_found' });
      let body = '';
      for await (const chunk of req) body += chunk;
      req.query = Object.fromEntries(url.searchParams);
      try {
        req.body = body ? JSON.parse(body) : undefined;
      } catch {
        req.body = undefined;
      }
      const mod = await import(pathToFileURL(file).href);
      return mod.default(req, vercelRes(res));
    }
    let file = path.join(root, 'dist', decodeURIComponent(url.pathname));
    if (!file.startsWith(path.join(root, 'dist')) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'dist', 'index.html');
    res.setHeader('content-type', TYPES[path.extname(file)] || 'application/octet-stream');
    fs.createReadStream(file).pipe(res);
  })
  .listen(port, () => console.log(`Fuel running at http://localhost:${port}`));
