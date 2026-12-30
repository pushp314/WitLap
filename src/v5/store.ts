import { blank, validate, type Profile } from "./model.ts";

// V5 has no V4 backup adapter. Every first choice and Focus result uses one
// read/compare/write transaction, including competing tabs on the same device.
export class Conflict extends Error {}
export class Vault {
  db?: IDBDatabase;
  blocked = false;
  constructor(public name = "witlap-v5-synthetic-1") {}
  async open() {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open(this.name, 1);
      r.onupgradeneeded = () => r.result.createObjectStore("slots");
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.onblocked = () => reject(new Conflict());
    });
    this.db = db;
    db.onversionchange = () => db.close();
  }
  async read(key: string): Promise<Profile> {
    if (!this.db) throw Error("Unavailable");
    const db = this.db;
    return new Promise((resolve, reject) => {
      const req = db.transaction("slots").objectStore("slots").get(key);
      req.onsuccess = () => {
        try {
          resolve(req.result === undefined ? blank() : validate(req.result));
        } catch {
          reject(new Conflict("Unreadable progress"));
        }
      };
      req.onerror = () => reject(req.error);
    });
  }
  async write(
    key: string,
    state: Profile,
    change: (p: Profile) => void,
  ): Promise<Profile> {
    const next = structuredClone(state);
    change(next);
    next.revision++;
    validate(next);
    if (!this.db || this.blocked) {
      this.blocked = true;
      return next;
    }
    const db = this.db;
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("slots", "readwrite");
        const slot = tx.objectStore("slots"),
          read = slot.get(key);
        read.onsuccess = () => {
          if ((read.result?.revision ?? 0) !== state.revision) {
            reject(new Conflict());
            tx.abort();
            return;
          }
          slot.put(next, key);
        };
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
      });
      if ((await this.read(key)).revision !== next.revision)
        throw new Conflict();
    } catch (e) {
      if (e instanceof Conflict) throw e;
      this.blocked = true;
    }
    return next;
  }
}
