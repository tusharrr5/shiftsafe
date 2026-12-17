/**
 * Invokes the BUILT Lambda bundle (dist/lambda/index.mjs) with API Gateway v2 events,
 * using in-memory storage (STORAGE=memory) — proves the handler works without AWS.
 * Usage: npm run build:lambda && npm run invoke:lambda
 */
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { replanShift } from '../core/replan';
import { addMinutesLocal, toIstLocal } from '../core/time';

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

const fc = await handler(event('GET', '/api/forecast', { city: 'ghaziabad', date: tomorrow, start: '6', hours: '8', scenario: 'fog', breakMin: '30', flex: '2' }));
const parsed = JSON.parse(String(fc.body));
console.log('forecast(fog)', fc.statusCode, 'source=', parsed.data.source, 'break=', parsed.analysis.suggestion.start);
const opt = parsed.optimizer;
console.log('optimizer', opt.explanation.code, 'recommended=', opt.recommended.start, '->', opt.recommended.end,
  'high-concern', opt.original.highConcernHours, '->', opt.recommended.highConcernHours,
  'candidates=', opt.candidates.length);

const s = JSON.parse(String((await handler(event('POST', '/api/session'))).body));
const put = await handler(event('PUT', '/api/plan', {}, {
  version: 2, cityId: 'ghaziabad', scenario: 'fog', shift: opt.recommended.shift,
  originalShift: { date: tomorrow, startHour: 6, durationHours: 8 }, flexHours: 2,
  breakStart: opt.recommended.breakSuggestion.start, breakMinutes: 30,
}, s.token));
console.log('plan put', put.statusCode);
const get = await handler(event('GET', '/api/plan', {}, undefined, s.token));
const saved = JSON.parse(String(get.body)).plan;
console.log('plan get', get.statusCode, 'version=', saved.version, 'shift=', saved.shift, 'break=', saved.breakStart);
const other = await handler(event('GET', '/api/plan', {}, undefined, 'x'.repeat(43)));
console.log('other session', other.statusCode);

// Replan: a shift that started two hours ago (deterministic "active" demo), through the real handler.
const nowIst = toIstLocal(new Date());
const activeStart = addMinutesLocal(`${nowIst.slice(0, 13)}:00`, -120);
const activeShift = { date: activeStart.slice(0, 10), startHour: Number(activeStart.slice(11, 13)), durationHours: 8 };
const afc = JSON.parse(String((await handler(event('GET', '/api/forecast', {
  city: 'ghaziabad', date: activeShift.date, start: String(activeShift.startHour), hours: '8', scenario: 'active', breakMin: '30', flex: '0',
}))).body));
const rp = replanShift({
  shift: activeShift, originalShift: activeShift, flexHours: 2, breakStart: afc.analysis.suggestion.start, breakMinutes: 30,
  points: afc.points, now: new Date(), forecast: { source: afc.data.source, fetchedAt: afc.data.fetchedAt },
});
const opt3 = rp.reschedule.find((o) => o.pauseHours === rp.recommendedPauseHours);
console.log('replan', rp.status, 'elapsed=', rp.elapsedMinutes, 'min, remaining high-concern=', rp.remaining?.highConcernHours,
  'pause option=', opt3 ? `${opt3.pauseStart} -> ${opt3.resumeAt}, ends ${opt3.newEnd}` : 'none');
if (opt3) {
  const rput = await handler(event('PUT', '/api/plan', {}, {
    version: 2, cityId: 'ghaziabad', scenario: 'active', shift: activeShift, originalShift: activeShift, flexHours: 2,
    breakStart: afc.analysis.suggestion.start, breakMinutes: 30,
    replan: { choice: 'reschedule', pauseStart: opt3.pauseStart, pauseHours: opt3.pauseHours, resumeAt: opt3.resumeAt, newEnd: opt3.newEnd },
  }, s.token));
  const back = JSON.parse(String((await handler(event('GET', '/api/plan', {}, undefined, s.token))).body)).plan;
  console.log('replan put', rput.statusCode, 'stored=', back.replan?.choice, back.replan?.pauseStart, '->', back.replan?.newEnd);
}
