/**
 * AWS Lambda entry point (API Gateway HTTP API, payload format 2.0).
 * Same router as the local dev server; storage is DynamoDB.
 */
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { createApi, type ApiDeps } from '../core/api.js';
import { MemoryStore } from '../core/storage.js';
import { DynamoStore } from './dynamo-store.js';

function buildStore(): { store: ApiDeps['store']; name: string } {
  const table = process.env.TABLE_NAME;
  if (process.env.STORAGE === 'memory' || !table) return { store: new MemoryStore(), name: 'memory' };
  return { store: new DynamoStore(table), name: `dynamodb (${table})` };
}

const { store, name } = buildStore();

// Created once per execution environment and reused across warm invocations.
const handle = createApi({
  store,
  fetch: (url, init) => fetch(url, init),
  cacheMinutes: Number(process.env.FORECAST_CACHE_MINUTES ?? 20),
  upstreamTimeoutMs: 8000,
  storageName: name,
  log: (e) => console.log(JSON.stringify(e)),
});

export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> {
  const rawBody = event.body ?? null;
  const body = rawBody && event.isBase64Encoded ? Buffer.from(rawBody, 'base64').toString('utf8') : rawBody;
  const headers: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(event.headers ?? {})) headers[k.toLowerCase()] = v;
  const out = await handle({
    method: event.requestContext.http.method,
    path: event.rawPath,
    query: event.queryStringParameters ?? {},
    headers,
    body,
  });
  return { statusCode: out.status, headers: out.headers, body: out.body };
}
