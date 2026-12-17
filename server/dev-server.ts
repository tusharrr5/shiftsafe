/**
 * Local API server for `npm run dev`. Uses exactly the same router as the Lambda function,
 * with a file-backed storage adapter instead of DynamoDB — no AWS credentials needed.
 */
import { createServer } from 'node:http';
import { createApi } from '../core/api.js';
import { FileStore } from './file-store.js';

const port = Number(process.env.API_PORT ?? 8787);
const dataFile = process.env.LOCAL_DATA_FILE ?? '.data/local-store.json';

const store = await FileStore.open(dataFile);
const handle = createApi({
  store,
  fetch: (url, init) => fetch(url, init),
  cacheMinutes: Number(process.env.FORECAST_CACHE_MINUTES ?? 20),
  storageName: `local-file (${dataFile})`,
  log: (e) => console.log(JSON.stringify(e)),
});

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 16_384) {
      res.writeHead(413).end();
      return;
    }
    chunks.push(c as Buffer);
  }
  const headers: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(req.headers)) headers[k.toLowerCase()] = Array.isArray(v) ? v.join(',') : v;
  const out = await handle({
    method: req.method ?? 'GET',
    path: url.pathname,
    query: Object.fromEntries(url.searchParams),
    headers,
    body: chunks.length ? Buffer.concat(chunks).toString('utf8') : null,
  });
  res.writeHead(out.status, out.headers).end(out.body);
}).listen(port, () => {
  console.log(`ShiftSafe local API on http://localhost:${port}  (storage: ${dataFile})`);
});
