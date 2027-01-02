// Device storage adapter for rates-hour-v1 using the existing IndexedDB "slots" store.
// Distinct namespace ("rates-v1:") keeps guest, accounts and Skill Dojo completely isolated.
// Tracks owner-specific append-only exposure history across sessions and restarts.
import {
  collectExposedItemIds,
  createRatesSession,
  RATES_MAX_EXPOSURE_ITEMS,
  resumeRatesSession,
  type CreateRatesSessionInput,
  type RatesActionResult,
  type RatesDisputeInfo,
  type RatesSession,
} from "./rates.ts";

export const RATES_STORAGE_PREFIX = "rates-v1:" as const;
export const RATES_STORE_SCHEMA = "witlap-rates-store/1" as const;

const OWNER_RE = /^(?:guest|account:[A-Za-z0-9_-]{1,128}|[A-Za-z0-9][A-Za-z0-9_-]{0,63})$/;
const ITEM_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const RESERVED_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const RECORD_KEYS_LEGACY = "owner revision schema session";
const RECORD_KEYS = "exposureKnown exposureLedger owner revision schema session";
const RECORD_KEYS_DISPUTED = "dispute exposureKnown exposureLedger owner revision schema session";

export type RatesStoreRecord = {
  schema: typeof RATES_STORE_SCHEMA;
  owner: string;
  revision: number;
  session: RatesSession | null;
  exposureKnown: boolean;
  exposureLedger: string[];
  dispute?: RatesDisputeInfo | null;
};

export type RatesConflictKind =
  | "split_reveal"
  | "split_hint"
  | "attempt_conflict"
  | "stale"
  | "corrupt"
  | "owner_mismatch"
  | "exposure_conflict"
  | "history_conflict";

export type RatesConflictReason =
  | "stale"
  | "corrupt"
  | "owner_mismatch"
  | "exposure_conflict"
  | "history_conflict";

export type RatesConflictDetail = {
  reason: RatesConflictReason;
  conflictKind?: RatesConflictKind;
  disputedSlots?: string[];
  disputedItemIds?: string[];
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
    exposureKnown: true,
    exposureLedger: [],
  };
}

function normalizeLedger(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length > RATES_MAX_EXPOSURE_ITEMS) return null;
  const set = new Set<string>();
  for (const id of raw) {
    if (typeof id !== "string" || !ITEM_ID_RE.test(id)) return null;
    set.add(id);
  }
  return [...set].sort();
}

function mergeLedgers(a: readonly string[], b: readonly string[]): string[] | null {
  const set = new Set<string>([...a, ...b]);
  if (set.size > RATES_MAX_EXPOSURE_ITEMS) return null;
  return [...set].sort();
}

function validateRecord(
  raw: unknown,
  expectedOwner: string,
): { ok: true; record: RatesStoreRecord } | { ok: false; reason: "corrupt" | "owner_mismatch" } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, reason: "corrupt" };
  }
  if (Object.getPrototypeOf(raw) !== Object.prototype) return { ok: false, reason: "corrupt" };
  const keys = Object.keys(raw);
  if (keys.some((k) => RESERVED_KEYS.has(k))) return { ok: false, reason: "corrupt" };
  const sorted = keys.sort().join(" ");
  const isDisputed = sorted === RECORD_KEYS_DISPUTED;
  const isCurrent = sorted === RECORD_KEYS || isDisputed;
  const isLegacy = sorted === RECORD_KEYS_LEGACY;
  if (!isCurrent && !isLegacy) return { ok: false, reason: "corrupt" };
  const rec = raw as Record<string, unknown>;
  if (rec.schema !== RATES_STORE_SCHEMA) return { ok: false, reason: "corrupt" };
  if (!Number.isSafeInteger(rec.revision) || Number(rec.revision) < 0) {
    return { ok: false, reason: "corrupt" };
  }
  if (rec.owner !== expectedOwner) return { ok: false, reason: "owner_mismatch" };

  let exposureKnown = true;
  let exposureLedger: string[] = [];
  let dispute: RatesDisputeInfo | null = null;
  if (isCurrent) {
    if (typeof rec.exposureKnown !== "boolean") return { ok: false, reason: "corrupt" };
    const ledger = normalizeLedger(rec.exposureLedger);
    if (!ledger) return { ok: false, reason: "corrupt" };
    exposureKnown = rec.exposureKnown;
    exposureLedger = ledger;
  }
  if (isDisputed && rec.dispute !== null) {
    const d = rec.dispute as Record<string, unknown>;
    if (
      !d ||
      typeof d !== "object" ||
      Array.isArray(d) ||
      d.status !== "unresolved" ||
      !Array.isArray(d.slots) ||
      !Array.isArray(d.itemIds)
    ) {
      return { ok: false, reason: "corrupt" };
    }
    dispute = {
      status: "unresolved",
      slots: d.slots.filter((x): x is string => typeof x === "string"),
      itemIds: d.itemIds.filter((x): x is string => typeof x === "string"),
      ...(Array.isArray(d.kinds) ? { kinds: d.kinds.filter((x): x is string => typeof x === "string") } : {}),
    };
  }

  if (rec.session === null) {
    return {
      ok: true,
      record: {
        schema: RATES_STORE_SCHEMA,
        owner: expectedOwner,
        revision: Number(rec.revision),
        session: null,
        exposureKnown,
        exposureLedger,
        ...(dispute ? { dispute } : {}),
      },
    };
  }
  const resumed = resumeRatesSession(rec.session);
  if (!resumed.ok) return { ok: false, reason: "corrupt" };
  if (resumed.session.source.owner !== expectedOwner) {
    return { ok: false, reason: "owner_mismatch" };
  }
  const merged = mergeLedgers(exposureLedger, collectExposedItemIds(resumed.session));
  if (!merged) return { ok: false, reason: "corrupt" };
  if (isLegacy) exposureKnown = resumed.session.exposure.status === "known";
  else exposureKnown = exposureKnown && resumed.session.exposure.status === "known";
  return {
    ok: true,
    record: {
      schema: RATES_STORE_SCHEMA,
      owner: expectedOwner,
      revision: Number(rec.revision),
      session: resumed.session,
      exposureKnown,
      exposureLedger: merged,
      ...(dispute ? { dispute } : {}),
    },
  };
}

function checkCrossSessionExposure(
  stored: RatesStoreRecord,
  candidate: RatesSession,
): boolean {
  if (stored.session && candidate.sessionId === stored.session.sessionId) return true;
  if (!stored.exposureKnown && candidate.exposure.status !== "unknown") return false;
  return stored.exposureLedger.every((id) => candidate.exposure.priorItemIds.includes(id));
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function classifySlotConflict(
  prev: RatesSession["coach"],
  next: RatesSession["coach"],
): "split_reveal" | "split_hint" | "attempt_conflict" | null {
  if (prev.itemId !== next.itemId) return "attempt_conflict";
  const prevUnrevealedAns = Boolean(prev.firstAttempt && !prev.firstAttempt.revealedBeforeAnswer);
  const nextUnrevealedAns = Boolean(next.firstAttempt && !next.firstAttempt.revealedBeforeAnswer);
  if (
    (prev.revealed && !prev.firstAttempt && nextUnrevealedAns) ||
    (next.revealed && !next.firstAttempt && prevUnrevealedAns)
  ) {
    return "split_reveal";
  }
  if (
    (!prev.firstAttempt && next.firstAttempt && next.firstAttempt.hintsUsed < prev.hintsUsed) ||
    (!next.firstAttempt && prev.firstAttempt && prev.firstAttempt.hintsUsed < next.hintsUsed)
  ) {
    return "split_hint";
  }
  if (prev.firstAttempt !== null && next.firstAttempt !== null && !sameJson(prev.firstAttempt, next.firstAttempt)) {
    return "attempt_conflict";
  }
  return null;
}

function inspectSessionConflict(
  prev: RatesSession | null,
  next: RatesSession,
): { conflictKind?: RatesConflictKind; disputedSlots?: string[]; disputedItemIds?: string[] } {
  if (!prev || prev.sessionId !== next.sessionId) return {};
  const pairs: [string, RatesSession["coach"], RatesSession["coach"]][] = [
    ["coach", prev.coach, next.coach],
    ["application", prev.application, next.application],
  ];
  const n = Math.min(prev.reviews.length, next.reviews.length);
  for (let i = 0; i < n; i++) {
    pairs.push([`review:${prev.reviews[i].itemId}`, prev.reviews[i], next.reviews[i]]);
  }
  const slots: string[] = [];
  const itemIds: string[] = [];
  let kind: RatesConflictKind | undefined;
  for (const [label, a, b] of pairs) {
    const k = classifySlotConflict(a, b);
    if (k) {
      if (!kind || k === "split_reveal") kind = k;
      slots.push(label);
      itemIds.push(a.itemId);
    }
  }
  return kind ? { conflictKind: kind, disputedSlots: slots, disputedItemIds: [...new Set(itemIds)] } : {};
}

function checkSlotMonotonic(prev: RatesSession["coach"], next: RatesSession["coach"]): boolean {
  if (prev.itemId !== next.itemId) return false;
  if (prev.openedAtMs !== null && (next.openedAtMs !== prev.openedAtMs || next.openedDay !== prev.openedDay)) return false;
  if (next.hintsUsed < prev.hintsUsed || (prev.revealed && !next.revealed)) return false;
  if (prev.revealed && !prev.firstAttempt && next.firstAttempt && !next.firstAttempt.revealedBeforeAnswer) return false;
  if (!prev.firstAttempt && next.firstAttempt && next.firstAttempt.hintsUsed < prev.hintsUsed) return false;
  if (prev.firstAttempt !== null && !sameJson(prev.firstAttempt, next.firstAttempt)) return false;
  if (prev.retry !== null && !sameJson(prev.retry, next.retry)) return false;
  return true;
}

function checkSameSessionMonotonic(prev: RatesSession | null, next: RatesSession): boolean {
  if (!prev || prev.sessionId !== next.sessionId) return true;
  if (
    !sameJson(prev.source, next.source) ||
    prev.startedAtMs !== next.startedAtMs ||
    prev.startedDay !== next.startedDay ||
    next.lastAtMs < prev.lastAtMs ||
    next.seq < prev.seq ||
    (prev.exposure.status === "unknown" && next.exposure.status !== "unknown") ||
    !prev.exposure.priorItemIds.every((id) => next.exposure.priorItemIds.includes(id)) ||
    (prev.declaredGuess !== null && next.declaredGuess !== prev.declaredGuess) ||
    (prev.completedAtMs !== null && (next.completedAtMs !== prev.completedAtMs || next.completedDay !== prev.completedDay)) ||
    !checkSlotMonotonic(prev.coach, next.coach) ||
    !checkSlotMonotonic(prev.application, next.application) ||
    next.reviews.length < prev.reviews.length
  ) {
    return false;
  }
  return prev.reviews.every((slot, i) => checkSlotMonotonic(slot, next.reviews[i]));
}

export class RatesStore {
  session: RatesSession | null = null;
  revision = 0;
  locked = false;
  local = false;
  exposureKnown = true;
  exposureLedger: string[] = [];
  dispute: RatesDisputeInfo | null = null;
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
    this.exposureKnown = true;
    this.exposureLedger = [];
    this.dispute = null;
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
    this.exposureKnown = latest.record.exposureKnown;
    this.exposureLedger = [...latest.record.exposureLedger];
    this.dispute = latest.record.dispute ? structuredClone(latest.record.dispute) : null;
    return {
      revision: this.revision,
      session: this.session ? structuredClone(this.session) : null,
    };
  }

  async quarantine(dispute: RatesDisputeInfo): Promise<void> {
    if (!this.owner || !this.key) throw Error("RatesStore must be opened first");
    const prior = this.dispute;
    const next: RatesDisputeInfo = {
      status: "unresolved",
      slots: [...new Set([...(prior?.slots ?? []), ...dispute.slots])],
      itemIds: [...new Set([...(prior?.itemIds ?? []), ...dispute.itemIds])],
      kinds: [...new Set([...(prior?.kinds ?? []), ...(dispute.kinds ?? [])])],
    };
    const rec: RatesStoreRecord = {
      schema: RATES_STORE_SCHEMA,
      owner: this.owner,
      revision: this.revision + 1,
      session: this.session ? structuredClone(this.session) : null,
      exposureKnown: this.exposureKnown,
      exposureLedger: [...this.exposureLedger],
      dispute: next,
    };
    if (this.db) {
      const db = this.db, key = this.key;
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("slots", "readwrite");
        const slots = tx.objectStore("slots");
        const read = slots.get(key);
        read.onsuccess = () => {
          const current = read.result === undefined
            ? { ok: true as const, record: emptyRecord(rec.owner) }
            : validateRecord(read.result, rec.owner);
          if (!current.ok || current.record.revision !== rec.revision - 1) {
            reject(new Error("Stale or invalid quarantine record. Reload before retrying."));
            tx.abort();
            return;
          }
          slots.put(rec, key);
        };
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error ?? new Error("Transaction aborted"));
      });
    }
    this.revision = rec.revision;
    this.dispute = next;
  }

  exposureSnapshot(): { known: boolean; itemIds: string[] } {
    return { known: this.exposureKnown, itemIds: [...this.exposureLedger] };
  }

  createSession(input: Omit<CreateRatesSessionInput, "owner" | "priorExposure">): RatesActionResult {
    if (!this.owner || !this.key) {
      return { ok: false, code: "invalid_owner", message: "RatesStore must be opened first." };
    }
    return createRatesSession({
      ...input,
      owner: this.owner,
      priorExposure: this.exposureKnown
        ? { status: "known", itemIds: [...this.exposureLedger] }
        : { status: "unknown", itemIds: [...this.exposureLedger] },
    });
  }

  conflictCopies(): RatesConflictDetail | null {
    return this.lastConflict ? structuredClone(this.lastConflict) : null;
  }

  async readLatest(): Promise<{ revision: number; session: RatesSession | null; exposureLedger: string[] }> {
    if (!this.db) {
      return {
        revision: this.revision,
        session: this.session ? structuredClone(this.session) : null,
        exposureLedger: [...this.exposureLedger],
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
      exposureLedger: [...latest.record.exposureLedger],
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
    let nextLedger = mergeLedgers(this.exposureLedger, collectExposedItemIds(candidate));
    if (!nextLedger) throw Error("Exposure history capacity exceeded");
    let nextKnown = this.exposureKnown && candidate.exposure.status === "known";
    const nextRecord: RatesStoreRecord = {
      schema: RATES_STORE_SCHEMA,
      owner,
      revision: expectedRevision + 1,
      session: structuredClone(candidate),
      exposureKnown: nextKnown,
      exposureLedger: nextLedger,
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
          if (parsed.record.dispute?.status === "unresolved") {
            conflict = {
              reason: "history_conflict",
              conflictKind: "history_conflict",
              disputedSlots: [...parsed.record.dispute.slots],
              disputedItemIds: [...parsed.record.dispute.itemIds],
              owner,
              localRevision: expectedRevision,
              storedRevision: parsed.record.revision,
              local: structuredClone(candidate),
              stored: parsed.record.session ? structuredClone(parsed.record.session) : null,
            };
            tx.abort();
            return;
          }
          if (parsed.record.revision !== expectedRevision) {
            conflict = {
              reason: "stale",
              ...inspectSessionConflict(parsed.record.session, candidate),
              owner,
              localRevision: expectedRevision,
              storedRevision: parsed.record.revision,
              local: structuredClone(candidate),
              stored: parsed.record.session ? structuredClone(parsed.record.session) : null,
            };
            tx.abort();
            return;
          }
          if (!checkCrossSessionExposure(parsed.record, candidate)) {
            conflict = {
              reason: "exposure_conflict",
              owner,
              localRevision: expectedRevision,
              storedRevision: parsed.record.revision,
              local: structuredClone(candidate),
              stored: parsed.record.session ? structuredClone(parsed.record.session) : null,
            };
            tx.abort();
            return;
          }
          if (!checkSameSessionMonotonic(parsed.record.session, candidate)) {
            conflict = {
              reason: "history_conflict",
              ...inspectSessionConflict(parsed.record.session, candidate),
              owner,
              localRevision: expectedRevision,
              storedRevision: parsed.record.revision,
              local: structuredClone(candidate),
              stored: parsed.record.session ? structuredClone(parsed.record.session) : null,
            };
            tx.abort();
            return;
          }
          const merged = mergeLedgers(parsed.record.exposureLedger, collectExposedItemIds(candidate));
          if (!merged) {
            conflict = {
              reason: "corrupt",
              owner,
              localRevision: expectedRevision,
              storedRevision: parsed.record.revision,
              local: structuredClone(candidate),
              stored: parsed.record.session ? structuredClone(parsed.record.session) : null,
            };
            tx.abort();
            return;
          }
          nextLedger = merged;
          nextKnown = parsed.record.exposureKnown && candidate.exposure.status === "known";
          nextRecord.exposureLedger = nextLedger;
          nextRecord.exposureKnown = nextKnown;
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
    } else {
      if (this.dispute?.status === "unresolved") {
        const detail: RatesConflictDetail = {
          reason: "history_conflict",
          conflictKind: "history_conflict",
          disputedSlots: [...this.dispute.slots],
          disputedItemIds: [...this.dispute.itemIds],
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
      if (expectedRevision !== this.revision) {
        const detail: RatesConflictDetail = {
          reason: "stale",
          ...inspectSessionConflict(this.session, candidate),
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
      if (!checkCrossSessionExposure(
        { schema: RATES_STORE_SCHEMA, owner, revision: this.revision, session: this.session, exposureKnown: this.exposureKnown, exposureLedger: this.exposureLedger },
        candidate,
      )) {
        const detail: RatesConflictDetail = {
          reason: "exposure_conflict",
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
      if (!checkSameSessionMonotonic(this.session, candidate)) {
        const detail: RatesConflictDetail = {
          reason: "history_conflict",
          ...inspectSessionConflict(this.session, candidate),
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
    this.exposureKnown = nextKnown;
    this.exposureLedger = [...nextLedger];
    this.lastConflict = null;
    return {
      revision: this.revision,
      session: structuredClone(candidate),
    };
  }
}
