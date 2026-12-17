/** EventBridge Scheduler target: refreshes the shared city forecast cache in DynamoDB. */
import { refreshForecasts } from '../core/refresh.js';
import { DynamoStore } from './dynamo-store.js';

const table = process.env.TABLE_NAME;

export async function handler(): Promise<{ locked: boolean; refreshed: number; failed: number }> {
  if (!table) throw new Error('TABLE_NAME is not set');
  const { locked, results } = await refreshForecasts({
    store: new DynamoStore(table),
    fetch: (url, init) => fetch(url, init),
    timeoutMs: 8000,
    log: (e) => console.log(JSON.stringify(e)),
  });
  return {
    locked,
    refreshed: results.filter((r) => r.status === 'refreshed').length,
    failed: results.filter((r) => r.status === 'failed').length,
  };
}
