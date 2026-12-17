/**
 * Storage port shared by the local dev server (file/memory adapters) and Lambda (DynamoDB adapter).
 * Keys: SESSION#<sha256(token)>, PLAN#<sha256(token)>, FORECAST#<city>.
 * Every item has an expiry; adapters must treat expired items as absent
 * (DynamoDB TTL deletion is lazy, so the DynamoDB adapter checks too).
 */
export interface StoredItem<T = unknown> {
  value: T;
  /** Epoch seconds. */
  expiresAt: number;
  updatedAt: string;
}

export interface Store {
  get<T>(key: string): Promise<StoredItem<T> | null>;
  put<T>(key: string, value: T, ttlSeconds: number): Promise<void>;
  delete(key: string): Promise<void>;
  /** Write only if the key is absent or expired. Returns false if someone else holds it (used as a lock). */
  putIfAbsent<T>(key: string, value: T, ttlSeconds: number): Promise<boolean>;
}

export class MemoryStore implements Store {
  protected items = new Map<string, StoredItem>();
  constructor(private readonly now: () => Date = () => new Date()) {}

  async get<T>(key: string): Promise<StoredItem<T> | null> {
    const item = this.items.get(key);
    if (!item) return null;
    if (item.expiresAt * 1000 <= this.now().getTime()) {
      this.items.delete(key);
      return null;
    }
    return item as StoredItem<T>;
  }

  async put<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    const now = this.now();
    this.items.set(key, {
      value,
      expiresAt: Math.floor(now.getTime() / 1000) + ttlSeconds,
      updatedAt: now.toISOString(),
    });
    await this.persist();
  }

  async delete(key: string): Promise<void> {
    this.items.delete(key);
    await this.persist();
  }

  async putIfAbsent<T>(key: string, value: T, ttlSeconds: number): Promise<boolean> {
    if (await this.get(key)) return false;
    await this.put(key, value, ttlSeconds);
    return true;
  }

  /** Hook for subclasses that persist to disk. */
  protected async persist(): Promise<void> {}
}
