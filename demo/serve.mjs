// A tiny web server for this folder: npm run demo
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..'), types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
export const serve = (port = 0) => new Promise(done => {
  const server = createServer(async (ask, answer) => {
    try {
      let path = normalize(decodeURIComponent(new URL(ask.url, 'http://x').pathname)); if (path.endsWith('/')) path += 'index.html';
      const body = await readFile(join(root, path)); answer.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
    } catch { answer.writeHead(404).end('Not found'); }
  }).listen(port, '127.0.0.1', () => done(server));
});
if (process.argv[1] === import.meta.filename) { const server = await serve(Number(process.env.PORT) || 8080); console.log(`http://127.0.0.1:${server.address().port}/demo/`); }
