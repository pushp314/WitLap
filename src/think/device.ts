import { emptyBook, validateBook, type Book } from "./engine.ts";
import { Conflict } from "../v5/store.ts";

// Same database, distinct keys. No change to official snapshots or their RPC.
export class Journal {
  book = emptyBook();
  locked = false;
  local = false;
  private db?: IDBDatabase;
  private key = "";
  async open(db: IDBDatabase | undefined, owner: string) {
    this.key = "think-v1:" + owner;
    this.db = db;
    this.local = !db;
    this.locked = false;
    this.book = emptyBook();
    if (!db) return;
    try {
      this.book = await this.read(this.key);
    } catch {
      this.locked = true;
    }
  }
  private read(key: string): Promise<Book> {
    return new Promise((resolve, reject) => {
      const req = this.db!.transaction("slots").objectStore("slots").get(key);
      req.onsuccess = () => {
        try {
          resolve(
            req.result === undefined ? emptyBook() : validateBook(req.result),
          );
        } catch (e) {
          reject(e);
        }
      };
      req.onerror = () => reject(req.error);
    });
  }
  async mergeGuest() {
    if (!this.db || !this.key.startsWith("think-v1:account:"))
      throw Error("Unavailable");
    const other = await this.read("think-v1:guest");
    const tracks = { ...this.book.tracks };
    let added = 0,
      conflicts = 0;
    for (const [k, v] of Object.entries(other.tracks)) {
      if (!tracks[k]) {
        tracks[k] = v;
        added++;
      } else if (JSON.stringify(tracks[k]) !== JSON.stringify(v)) conflicts++;
    }
    if (added) await this.save({ ...this.book, tracks });
    return { added, conflicts };
  }
  async save(next: Book) {
    if (this.locked) throw new Conflict();
    validateBook(next);
    const owner = this.key;
    if (this.db) {
      const db = this.db,
        expected = JSON.stringify(this.book);
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction("slots", "readwrite"),
            slot = tx.objectStore("slots"),
            r = slot.get(owner);
          r.onsuccess = () => {
            if (
              r.result === undefined
                ? expected !== JSON.stringify(emptyBook())
                : JSON.stringify(r.result) !== expected
            ) {
              tx.abort();
              return;
            }
            slot.put(next, owner);
          };
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(new Conflict());
        });
      } catch {
        this.locked = true;
        throw new Conflict();
      }
    }
    if (owner !== this.key) throw new Conflict();
    this.book = next;
  }
}
