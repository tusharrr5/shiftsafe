/**
 * Invokes the BUILT Lambda bundle (dist/lambda/index.mjs) with API Gateway v2 events,
 * using in-memory storage (STORAGE=memory) — proves the handler works without AWS.
 * Usage: npm run build:lambda && npm run invoke:lambda
 */
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

process.env.STORAGE = 'memory';
const bundlePath = '../dist/lambda/index.mjs';
const { handler } = (await import(bundlePath)) as {
  handler: (e: APIGatewayProxyEventV2) => Promise<APIGatewayProxyStructuredResultV2>;
};

const event = (method: string, path: string, query: Record<string, string> = {}, body?: unknown, token?: string) => ({
  version: '2.0',
  routeKey: `${method} ${path}`,
  rawPath: path,
  rawQueryString: new URLSearchParams(query).toString(),
  queryStringParameters: query,
  headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
  requestContext: { http: { method, path } },
  body: body === undefined ? undefined : JSON.stringify(body),
  isBase64Encoded: false,
}) as unknown as APIGatewayProxyEventV2;

const ist = new Date(Date.now() + 330 * 60_000);
const tomorrow = new Date(ist.getTime() + 86_400_000).toISOString().slice(0, 10);

const health = await handler(event('GET', '/api/health'));
console.log('health', health.statusCode, health.body);

const fc = await handler(event('GET', '/api/forecast', { city: 'ghaziabad', date: tomorrow, start: '5', hours: '8', scenario: 'fog', breakMin: '30' }));
const parsed = JSON.parse(String(fc.body));
console.log('forecast(fog)', fc.statusCode, 'source=', parsed.data.source, 'break=', parsed.analysis.suggestion.start,
  'baseline=', parsed.baseline?.start);

const s = JSON.parse(String((await handler(event('POST', '/api/session'))).body));
const put = await handler(event('PUT', '/api/plan', {}, {
  cityId: 'ghaziabad', scenario: 'fog', shift: { date: tomorrow, startHour: 5, durationHours: 8 },
  breakStart: parsed.analysis.suggestion.start, breakMinutes: 30,
}, s.token));
console.log('plan put', put.statusCode);
const get = await handler(event('GET', '/api/plan', {}, undefined, s.token));
console.log('plan get', get.statusCode, get.body);
const other = await handler(event('GET', '/api/plan', {}, undefined, 'x'.repeat(43)));
console.log('other session', other.statusCode);
