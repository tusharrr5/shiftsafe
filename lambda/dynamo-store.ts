import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DeleteCommand, DynamoDBDocumentClient, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import type { Store, StoredItem } from '../core/storage.js';

/**
 * DynamoDB storage adapter. Single table, partition key `pk`, TTL attribute `ttl`.
 * Uses only GetItem, PutItem and DeleteItem — matching the IAM policy in template.yaml.
 */
export class DynamoStore implements Store {
  private readonly doc: DynamoDBDocumentClient;

  constructor(private readonly table: string, client?: DynamoDBClient, private readonly now = () => new Date()) {
    this.doc = DynamoDBDocumentClient.from(client ?? new DynamoDBClient({}), {
      marshallOptions: { removeUndefinedValues: true },
    });
  }

  async get<T>(key: string): Promise<StoredItem<T> | null> {
    const out = await this.doc.send(new GetCommand({ TableName: this.table, Key: { pk: key } }));
    const item = out.Item;
    if (!item) return null;
    // TTL deletion is lazy (can take up to ~48 h), so enforce expiry on read.
    if (Number(item.ttl) * 1000 <= this.now().getTime()) return null;
    return { value: item.value as T, expiresAt: Number(item.ttl), updatedAt: String(item.updatedAt) };
  }

  async put<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    const now = this.now();
    await this.doc.send(new PutCommand({
      TableName: this.table,
      Item: { pk: key, value, ttl: Math.floor(now.getTime() / 1000) + ttlSeconds, updatedAt: now.toISOString() },
    }));
  }

  /** Conditional PutItem: succeeds only if the item is absent or its TTL has passed. */
  async putIfAbsent<T>(key: string, value: T, ttlSeconds: number): Promise<boolean> {
    const now = this.now();
    const nowS = Math.floor(now.getTime() / 1000);
    try {
      await this.doc.send(new PutCommand({
        TableName: this.table,
        Item: { pk: key, value, ttl: nowS + ttlSeconds, updatedAt: now.toISOString() },
        ConditionExpression: 'attribute_not_exists(pk) OR #ttl <= :now',
        ExpressionAttributeNames: { '#ttl': 'ttl' },
        ExpressionAttributeValues: { ':now': nowS },
      }));
      return true;
    } catch (e) {
      if ((e as { name?: string }).name === 'ConditionalCheckFailedException') return false;
      throw e;
    }
  }

  async delete(key: string): Promise<void> {
    await this.doc.send(new DeleteCommand({ TableName: this.table, Key: { pk: key } }));
  }
}
