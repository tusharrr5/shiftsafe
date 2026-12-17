import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { MemoryStore, type StoredItem } from '../core/storage.js';

/** Local storage adapter: the same Store contract as DynamoDB, persisted to a JSON file. */
export class FileStore extends MemoryStore {
  private writing: Promise<void> = Promise.resolve();

  private constructor(private readonly file: string) {
    super();
  }

  static async open(file: string): Promise<FileStore> {
    const s = new FileStore(file);
    try {
      const raw = JSON.parse(await readFile(file, 'utf8')) as Record<string, StoredItem>;
      for (const [k, v] of Object.entries(raw)) s.items.set(k, v);
    } catch {
      // First run or unreadable file: start empty.
    }
    return s;
  }

  protected override async persist(): Promise<void> {
    const snapshot = JSON.stringify(Object.fromEntries(this.items), null, 1);
    this.writing = this.writing.then(async () => {
      await mkdir(dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      await writeFile(tmp, snapshot);
      await rename(tmp, this.file);
    });
    await this.writing;
  }
}
