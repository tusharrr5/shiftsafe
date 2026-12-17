import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { DynamoStore } from '../lambda/dynamo-store';
import { addMinutesLocal, fromIstLocal, isValidLocal, toIstLocal } from '../core/time';
import { MESSAGES, placeholders, type MsgKey } from '../web/src/i18n';

describe('IST time helpers', () => {
  it('converts UTC instants to IST wall-clock and back', () => {
    expect(toIstLocal(new Date('2026-12-17T18:30:00Z'))).toBe('2026-12-18T00:00');
    expect(fromIstLocal('2026-12-18T00:00').toISOString()).toBe('2026-12-17T18:30:00.000Z');
    expect(addMinutesLocal('2026-12-31T23:30', 45)).toBe('2027-01-01T00:15');
    expect(isValidLocal('2026-12-18T25:00')).toBe(false);
  });
});

describe('i18n', () => {
  it('has every key in Hindi, non-empty, with matching placeholders', () => {
    for (const k of Object.keys(MESSAGES.en) as MsgKey[]) {
      expect(MESSAGES.hi[k], k).toBeTruthy();
      expect(placeholders(MESSAGES.hi[k]), k).toEqual(placeholders(MESSAGES.en[k]));
    }
  });
});

describe('DynamoDB adapter', () => {
  it('uses only GetItem/PutItem/DeleteItem and enforces TTL on read', async () => {
    const now = new Date('2026-12-17T10:00:00Z');
    const store = new DynamoStore('T', undefined, () => now);
    const sent: { name: string; input: Record<string, unknown> }[] = [];
    const items = new Map<string, Record<string, unknown>>();
    (store as unknown as { doc: { send: (c: { constructor: { name: string }; input: Record<string, unknown> }) => Promise<unknown> } }).doc = {
      send: async (c) => {
        sent.push({ name: c.constructor.name, input: c.input });
        const key = (c.input.Key as { pk: string } | undefined)?.pk ?? (c.input.Item as { pk: string }).pk;
        if (c.constructor.name === 'PutCommand') items.set(key, c.input.Item as Record<string, unknown>);
        if (c.constructor.name === 'DeleteCommand') items.delete(key);
        return { Item: items.get(key) };
      },
    };
    await store.put('PLAN#x', { a: 1 }, 60);
    expect(sent[0]!.input.Item).toMatchObject({ pk: 'PLAN#x', value: { a: 1 }, ttl: now.getTime() / 1000 + 60 });
    expect(await store.get('PLAN#x')).toMatchObject({ value: { a: 1 } });
    items.get('PLAN#x')!.ttl = now.getTime() / 1000 - 1; // expired but not yet deleted by DynamoDB
    expect(await store.get('PLAN#x')).toBeNull();
    await store.delete('PLAN#x');
    expect(new Set(sent.map((s) => s.name))).toEqual(new Set(['PutCommand', 'GetCommand', 'DeleteCommand']));
  });

  it('IAM policy in template.yaml grants exactly those three actions to each function', () => {
    const tpl = readFileSync('template.yaml', 'utf8');
    const actions = [...tpl.matchAll(/- (dynamodb:\w+)/g)].map((m) => m[1]);
    // Two functions (API + scheduled refresh), each with the same three item-level actions.
    expect(new Set(actions)).toEqual(new Set(['dynamodb:DeleteItem', 'dynamodb:GetItem', 'dynamodb:PutItem']));
    expect(actions).toHaveLength(6);
    expect(tpl).not.toMatch(/DynamoDBCrudPolicy|dynamodb:\*|dynamodb:Scan|dynamodb:Query/);
    expect(tpl).toMatch(/Default: DISABLED/); // scheduled refresh is off until deployment is approved
  });
});

describe('Lambda handler (API Gateway HTTP API v2 event)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('routes, decodes base64 bodies and returns structured responses', async () => {
    vi.stubEnv('STORAGE', 'memory');
    vi.resetModules();
    const { handler } = await import('../lambda/handler');
    const ev = (method: string, path: string, extra: Record<string, unknown> = {}) => ({
      version: '2.0', rawPath: path, headers: {}, requestContext: { http: { method, path } }, ...extra,
    }) as never;
    const health = await handler(ev('GET', '/api/health'));
    expect(health.statusCode).toBe(200);
    expect(JSON.parse(health.body!).storage).toBe('memory');

    const { token } = JSON.parse((await handler(ev('POST', '/api/session'))).body!);
    const ist = toIstLocal(new Date());
    const tomorrow = addMinutesLocal(`${ist.slice(0, 10)}T00:00`, 24 * 60).slice(0, 10);
    const body = Buffer.from(JSON.stringify({
      cityId: 'delhi', scenario: 'fog', shift: { date: tomorrow, startHour: 6, durationHours: 8 },
      breakStart: `${tomorrow}T08:00`, breakMinutes: 45,
    })).toString('base64');
    const put = await handler(ev('PUT', '/api/plan', { headers: { Authorization: `Bearer ${token}` }, body, isBase64Encoded: true }));
    expect(put.statusCode).toBe(200);
    expect(put.headers!['cache-control']).toBe('no-store');
  });
});
