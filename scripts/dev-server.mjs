// Local preview of the download site without Netlify or Render. Serves public/ and answers
// POST /api/solicitudes with the same validator and rate limits as the API service,
// stored in memory. Needs ../backend next to web/. Usage: npm run dev  (http://127.0.0.1:5050)
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, join, extname, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAccessRequestHandler, RequestError } from '../../backend/functions/access-requests.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const port = Number(process.env.PORT ?? 5050);
const host = process.env.HOST ?? '127.0.0.1';
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.apk': 'application/vnd.android.package-archive' };

function memoryDb() {
  const docs = new Map(); let auto = 0;
  const ref = path => ({ path, id: path.split('/').pop(), collection: name => collection(`${path}/${name}`) });
  const collection = path => ({ doc: id => ref(`${path}/${id ?? `local${++auto}`}`) });
  return { docs, collection, async runTransaction(fn) {
    const writes = [];
    const result = await fn({
      get: async r => ({ exists: docs.has(r.path), get: k => docs.get(r.path)?.[k] }),
      set: (r, d) => writes.push(() => docs.set(r.path, { ...d })),
      create: (r, d) => writes.push(() => docs.set(r.path, { ...d })),
      update: (r, d) => writes.push(() => docs.set(r.path, { ...docs.get(r.path), ...d })),
    });
    writes.forEach(w => w());
    return result;
  } };
}
const db = memoryDb();
const submit = createAccessRequestHandler(db, { organizationId: 'pilot-mine' });

createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname === '/api/salud') { res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true}'); return; }
  if (url.pathname === '/api/solicitudes') {
    if (req.method !== 'POST') { res.writeHead(405).end(); return; }
    let body = '';
    for await (const chunk of req) { body += chunk; if (body.length > 8192) { res.writeHead(413).end(); return; } }
    try {
      const out = await submit(JSON.parse(body || '{}'), req.socket.remoteAddress);
      const stored = [...db.docs.entries()].filter(([k]) => k.includes('/accessRequests/')).length;
      console.log(`Solicitud recibida (${out.reference}). Solicitudes guardadas en memoria: ${stored}`);
      res.writeHead(201, { 'Content-Type': 'application/json' }).end(JSON.stringify(out));
    } catch (error) {
      const status = error instanceof RequestError ? error.status : 400;
      res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: error instanceof RequestError ? error.message : 'Solicitud no válida.' }));
    }
    return;
  }
  let path = resolve(root, '.' + decodeURIComponent(url.pathname));
  if (path !== root && !path.startsWith(root + sep)) { res.writeHead(403).end(); return; }
  try {
    if ((await stat(path)).isDirectory()) path = join(path, 'index.html');
    const data = await readFile(path);
    res.writeHead(200, { 'Content-Type': types[extname(path)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' }).end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('No encontrado');
  }
}).listen(port, host, () => console.log(`Sitio de descargas en http://${host}:${port}`));
