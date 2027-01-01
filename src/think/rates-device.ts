// Device storage adapter for rates-hour-v1 using the existing IndexedDB "slots" store.
// Distinct namespace ("rates-v1:") keeps guest, accounts and Skill Dojo completely isolated.
// No cloud schema changes, no free-form reflections, no emails, no raw notebook text.
import { resumeRatesSession, type RatesSession } from "./rates.ts";

export const RATES_STORAGE_PREFIX = "rates-v1:" as const;
export const RATES_STORE_SCHEMA = "witlap-rates-store/1" as const;

const OWNER_RE = /^(?:guest|account:[A-Za-z0-9_-]{1,128}|[A-Za-z0-9][A-Za-z0-9_-]{0,63})$/;
const RESERVED_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const RECORD_KEYS = "owner revision schema session";

export type RatesStoreRecord = {
  schema: typeof RATES_STORE_SCHEMA;
  owner: string;
  revision: number;
  session: RatesSession | null;
};

export type RatesConflictReason = "stale" | "corrupt" | "owner_mismatch";

export type RatesConflictDetail = {
  reason: RatesConflictReason;
  owner: string;
  localRevision: number;
  storedRevision: number | null;
  local: RatesSession | null;
  stored: RatesSession | null;
};

export class RatesConflictError extends Error {
  readonly detail: RatesConflictDetail;
  constructor(detail: RatesConflictDetail) {
    super(`Rates storage conflict (${detail.reason})`);
    this.name = "RatesConflictError";
    this.detail = detail;
  }
}

export function ratesStorageKey(owner: string): string {
  if (typeof owner !== "string" || RESERVED_KEYS.has(owner) || !OWNER_RE.test(owner)) {
    throw Error("Invalid rates storage owner");
  }
  return RATES_STORAGE_PREFIX + owner;
}

function emptyRecord(owner: string): RatesStoreRecord {
  return {
    schema: RATES_STORE_SCHEMA,
    owner,
    revision: 0,
    session: null,
  };
}

function validateRecord(
  raw: unknown,
  expectedOwner: string,
): { ok: true; record: RatesStoreRecord } | { ok: false; reason: "corrupt" | "owner_mismatch" } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, reason: "corrupt" };
  }
  const proto = Object.getPrototypeOf(raw);
  if (proto !== Object.prototype) return { ok: false, reason: "corrupt" };
  const keys = Object.keys(raw);
  if (keys.some((k) => RESERVED_KEYS.has(k)) || keys.sort().join(" ") !== RECORD_KEYS) {
    return { ok: false, reason: "corrupt" };
  }
  const rec = raw as Record<string, unknown>;
  if (rec.schema !== RATES_STORE_SCHEMA) return { ok: false, reason: "corrupt" };
  if (!Number.isSafeInteger(rec.revision) || Number(rec.revision) < 0) {
    return { ok: false, reason: "corrupt" };
  }
  if (rec.owner !== expectedOwner) return { ok: false, reason: "owner_mismatch" };
  if (rec.session === null) {
    return {
      ok: true,
      record: {
        schema: RATES_STORE_SCHEMA,
        owner: expectedOwner,
        revision: Number(rec.revision),
        session: null,
      },
    };
  }
  const resumed = resumeRatesSession(rec.session);
  if (!resumed.ok) return { ok: false, reason: "corrupt" };
  if (resumed.session.source.owner !== expectedOwner) {
    return { ok: false, reason: "owner_mismatch" };
  }
  return {
    ok: true,
    record: {
      schema: RATES_STORE_SCHEMA,
      owner: expectedOwner,
      revision: Number(rec.revision),
      session: resumed.session,
    },
  };
}

export class RatesStore {
  session: RatesSession | null = null;
  revision = 0;
  locked = false;
  local = false;
  private db?: IDBDatabase;
  private owner = "";
  private key = "";
  private lastConflict: RatesConflictDetail | null = null;

  async open(
    db: IDBDatabase | undefined,
    owner: string,
  ): Promise<{ revision: number; session: RatesSession | null }> {
    const key = ratesStorageKey(owner);
    this.db = db;
    this.owner = owner;
    this.key = key;
    this.session = null;
    this.revision = 0;
    this.locked = false;
    this.local = !db;
    this.lastConflict = null;
    if (!db) return { revision: 0, session: null };
    const latest = await this.readSlot(db, key, owner);
    if (!latest.ok) {
      this.locked = true;
      this.lastConflict = {
        reason: latest.reason,
        owner,
        localRevision: 0,
        storedRevision: null,
        local: null,
        stored: null,
      };
      throw new RatesConflictError(this.lastConflict);
    }
    this.revision = latest.record.revision;
    this.session = latest.record.session ? structuredClone(latest.record.session) : null;
    return {
      revision: this.revision,
      session: this.session ? structuredClone(this.session) : null,
    };
  }

  conflictCopies(): RatesConflictDetail | null {
    return this.lastConflict ? structuredClone(this.lastConflict) : null;
  }

  async readLatest(): Promise<{ revision: number; session: RatesSession | null }> {
    if (!this.db) {
      return {
        revision: this.revision,
        session: this.session ? structuredClone(this.session) : null,
      };
    }
    const latest = await this.readSlot(this.db, this.key, this.owner);
    if (!latest.ok) {
      throw new RatesConflictError({
        reason: latest.reason,
        owner: this.owner,
        localRevision: this.revision,
        storedRevision: null,
        local: this.session ? structuredClone(this.session) : null,
        stored: null,
      });
    }
    return {
      revision: latest.record.revision,
      session: latest.record.session ? structuredClone(latest.record.session) : null,
    };
  }

  private readSlot(
    db: IDBDatabase,
    key: string,
    owner: string,
  ): Promise<{ ok: true; record: RatesStoreRecord } | { ok: false; reason: "corrupt" | "owner_mismatch" }> {
    return new Promise((resolve, reject) => {
      const tx = db.transaction("slots");
      const req = tx.objectStore("slots").get(key);
      req.onsuccess = () => {
        if (req.result === undefined) {
          resolve({ ok: true, record: emptyRecord(owner) });
          return;
        }
        resolve(validateRecord(req.result, owner));
      };
      req.onerror = () => reject(req.error);
    });
  }

  async save(
    nextSession: RatesSession,
    expectedRevision = this.revision,
  ): Promise<{ revision: number; session: RatesSession }> {
    if (!this.owner || !this.key) {
      throw Error("RatesStore must be opened before saving");
    }
    if (this.locked) {
      const detail = this.lastConflict ?? {
        reason: "stale" as const,
        owner: this.owner,
        localRevision: this.revision,
        storedRevision: null,
        local: this.session ? structuredClone(this.session) : null,
        stored: null,
      };
      throw new RatesConflictError(detail);
    }
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
      throw Error("Invalid expected revision");
    }
    const checked = resumeRatesSession(nextSession);
    if (!checked.ok) {
      throw Error(checked.message);
    }
    if (checked.session.source.owner !== this.owner) {
      const detail: RatesConflictDetail = {
        reason: "owner_mismatch",
        owner: this.owner,
        localRevision: expectedRevision,
        storedRevision: null,
        local: structuredClone(checked.session),
        stored: null,
      };
      this.locked = true;
      this.lastConflict = detail;
      throw new RatesConflictError(detail);
    }
    const owner = this.owner;
    const key = this.key;
    const candidate = checked.session;
    const nextRecord: RatesStoreRecord = {
      schema: RATES_STORE_SCHEMA,
      owner,
      revision: expectedRevision + 1,
      session: structuredClone(candidate),
    };

    if (this.db) {
      const db = this.db;
      let conflict: RatesConflictDetail | null = null;
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("slots", "readwrite");
        const slot = tx.objectStore("slots");
        const req = slot.get(key);
        req.onsuccess = () => {
          const parsed =
            req.result === undefined
              ? { ok: true as const, record: emptyRecord(owner) }
              : validateRecord(req.result, owner);
          if (!parsed.ok) {
            conflict = {
              reason: parsed.reason,
              owner,
              localRevision: expectedRevision,
              storedRevision: null,
              local: structuredClone(candidate),
              stored: null,
            };
            tx.abort();
            return;
          }
          if (parsed.record.revision !== expectedRevision) {
            conflict = {
              reason: "stale",
              owner,
              localRevision: expectedRevision,
              storedRevision: parsed.record.revision,
              local: structuredClone(candidate),
              stored: parsed.record.session ? structuredClone(parsed.record.session) : null,
            };
            tx.abort();
            return;
          }
          slot.put(nextRecord, key);
        };
        req.onerror = () => reject(req.error);
        tx.oncomplete = () => resolve();
        tx.onabort = () => {
          if (conflict) reject(new RatesConflictError(conflict));
          else reject(tx.error ?? new Error("Transaction aborted"));
        };
      }).catch((err) => {
        if (err instanceof RatesConflictError) {
          this.locked = true;
          this.lastConflict = err.detail;
          throw err;
        }
        throw err;
      });
    } else if (expectedRevision !== this.revision) {
      const detail: RatesConflictDetail = {
        reason: "stale",
        owner,
        localRevision: expectedRevision,
        storedRevision: this.revision,
        local: structuredClone(candidate),
        stored: this.session ? structuredClone(this.session) : null,
      };
      this.locked = true;
      this.lastConflict = detail;
      throw new RatesConflictError(detail);
    }

    if (key !== this.key || owner !== this.owner) {
      const detail: RatesConflictDetail = {
        reason: "owner_mismatch",
        owner,
        localRevision: expectedRevision,
        storedRevision: null,
        local: structuredClone(candidate),
        stored: null,
      };
      this.locked = true;
      this.lastConflict = detail;
      throw new RatesConflictError(detail);
    }

    this.revision = nextRecord.revision;
    this.session = structuredClone(candidate);
    this.lastConflict = null;
    return {
      revision: this.revision,
      session: structuredClone(candidate),
    };
  }
}
