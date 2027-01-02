// Pure opt-in cross-device learning sync adapter for rates-hour-v1 and think-v1.
// Kept separate from the active UI until Rafael completes integration review.
// Preserves Daily Lap/Focus rc1_backups, owner isolation, immutability and guest copies.
import {
  deriveRatesEvidence,
  deriveRatesView,
  resumeRatesSession,
  type RatesDisputeInfo,
  type RatesEvidence,
  type RatesPracticeSlot,
  type RatesSession,
  type RatesStage,
  type RatesView,
} from "../think/rates.ts";
import { validateBook, type Book } from "../think/engine.ts";

export const LEARNING_TRACKS = ["rates-hour-v1", "think-v1"] as const;
export type LearningTrackKey = (typeof LEARNING_TRACKS)[number];
export const LEARNING_SYNC_META_PREFIX = "learning-sync-v1:" as const;
export const LEARNING_SYNC_META_SCHEMA = "witlap-learning-sync-meta/1" as const;

export type ThinkSyncPayload = Book & {
  eventIds?: Record<string, string[]>;
};

export type LearningConflictKind =
  | "split_reveal"
  | "split_hint"
  | "attempt_conflict"
  | "history_conflict";

export type LearningDisputeRecord = {
  kind: LearningConflictKind;
  slots: string[];
  itemIds: string[];
  local: RatesSession | ThinkSyncPayload;
  remote: RatesSession | ThinkSyncPayload;
  recordedAt?: string;
  resolution?: string;
  resolvedAt?: string;
};

export type LearningDisputeEnvelope = {
  status: "unresolved";
  slots: string[];
  itemIds: string[];
  records: LearningDisputeRecord[];
};

export type LearningEnvelope<T = RatesSession | ThinkSyncPayload> = {
  track_key: LearningTrackKey;
  schema_version: 1;
  version: string;
  updated: string;
  state: T;
  dispute?: LearningDisputeEnvelope;
};

export type LearningSyncRpc = {
  read: <T = RatesSession | ThinkSyncPayload>(
    track: LearningTrackKey,
  ) => Promise<LearningEnvelope<T> | null>;
  save: <T = RatesSession | ThinkSyncPayload>(
    track: LearningTrackKey,
    doc: T,
    expectedVersion: string | null,
    requestId: string,
  ) => Promise<LearningEnvelope<T>>;
  flagConflict?: <T = RatesSession | ThinkSyncPayload>(
    track: LearningTrackKey,
    expectedVersion: string,
    payload: {
      kind: LearningConflictKind;
      slots: string[];
      itemIds: string[];
      local: T;
      remote: T;
    },
    requestId: string,
  ) => Promise<LearningEnvelope<T>>;
  resolveConflict?: <T = RatesSession | ThinkSyncPayload>(
    track: LearningTrackKey,
    expectedVersion: string,
    payload: { resolution: "keep_quarantined" | "acknowledge_assisted" | "confirm_answer_first" },
    requestId: string,
  ) => Promise<LearningEnvelope<T>>;
};

export type LearningSyncErrorCode =
  | "conflict"
  | "auth"
  | "permission"
  | "validation"
  | "network"
  | "invalid_ack"
  | "owner_mismatch";

export type LearningMergeResult<T> =
  | { ok: true; merged: T; source: "equal" | "local" | "remote" | "combined" }
  | {
      ok: false;
      code: "conflict" | "owner_mismatch" | "invalid";
      conflictKind?: LearningConflictKind;
      disputedSlots?: string[];
      disputedItemIds?: string[];
      reason: string;
      local: T;
      remote: T;
    };

export type GuestCopyResult =
  | { ok: true; accountCopy: RatesSession; guestOriginal: RatesSession }
  | { ok: false; code: "invalid_owner" | "invalid_session" | "not_guest"; reason: string };

export type LearningPendingRequest<T = RatesSession | ThinkSyncPayload> = {
  requestId: string;
  expectedVersion: string | null;
  payloadHash: string;
  doc: T;
};

export type LearningSyncMeta<T = RatesSession | ThinkSyncPayload> = {
  schema: typeof LEARNING_SYNC_META_SCHEMA;
  owner: string;
  track: LearningTrackKey;
  lastSyncedVersion: string | null;
  lastSyncedAt: string | null;
  pending: LearningPendingRequest<T> | null;
  conflict?: LearningDisputeEnvelope | null;
};

export type LearningSyncMetaStore = {
  get: (key: string) => unknown | Promise<unknown>;
  set: (key: string, value: LearningSyncMeta) => void | Promise<void>;
};

export type LearningReadOutcome<T> =
  | { ok: true; envelope: LearningEnvelope<T> | null }
  | { ok: false; code: LearningSyncErrorCode; message: string; error?: unknown };

export type LearningSaveOutcome<T> =
  | { ok: true; envelope: LearningEnvelope<T>; requestId: string; attempts: number }
  | {
      ok: false;
      code: LearningSyncErrorCode;
      message: string;
      requestId: string;
      attempts: number;
      error?: unknown;
      pending?: LearningPendingRequest<T> | null;
    };

export type LearningRestoreOutcome<T> =
  | { ok: true; action: "none"; state: T | null; version: string | null; dispute?: LearningDisputeEnvelope | null }
  | {
      ok: true;
      action: "upload" | "download" | "combined";
      state: T;
      version: string | null;
      dispute?: LearningDisputeEnvelope | null;
      withheldEvidence?: RatesEvidence | null;
      withheldView?: RatesView | null;
    }
  | {
      ok: false;
      code: LearningSyncErrorCode;
      conflictKind?: LearningConflictKind;
      disputedSlots?: string[];
      disputedItemIds?: string[];
      status?: "unresolved";
      message: string;
      local: T | null;
      remote: T | null;
      remoteVersion: string | null;
      serverFlagged?: boolean;
      dispute?: LearningDisputeEnvelope | null;
      withheldEvidence?: RatesEvidence | null;
    };

const ACCOUNT_OWNER_RE = /^account:[A-Za-z0-9_-]{1,128}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EVENT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const ALLOWED_THINK_KEYS = new Set(["times25", "times5", "times50", "times99"]);
const RESERVED_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const ENVELOPE_KEYS = "schema_version state track_key updated version";
const ENVELOPE_KEYS_DISPUTED = "dispute schema_version state track_key updated version";
const STAGE_RANK: Record<RatesStage, number> = {
  guess: 0,
  coach: 1,
  coach_feedback: 2,
  application: 3,
  application_feedback: 4,
  summary: 5,
  review: 6,
  review_feedback: 7,
};

export const canonicalJson = (v: unknown): string =>
  Array.isArray(v)
    ? "[" + v.map(canonicalJson).join(",") + "]"
    : v && typeof v === "object"
      ? "{" +
        Object.keys(v as Record<string, unknown>)
          .sort()
          .map((k) => JSON.stringify(k) + ":" + canonicalJson((v as Record<string, unknown>)[k]))
          .join(",") +
        "}"
      : JSON.stringify(v);

const same = (a: unknown, b: unknown) => canonicalJson(a) === canonicalJson(b);

export function learningSyncMetaKey(owner: string, track: LearningTrackKey): string {
  if (!ACCOUNT_OWNER_RE.test(owner)) throw Error("Invalid sync owner");
  if (!LEARNING_TRACKS.includes(track)) throw Error("Unsupported sync track");
  return `${LEARNING_SYNC_META_PREFIX}${owner}:${track}`;
}

export function createSyncRequestId(): string {
  const rand = globalThis.crypto?.randomUUID?.();
  if (typeof rand === "string" && UUID_RE.test(rand)) return rand;
  const hex = (n: number) =>
    Math.floor(Math.random() * 16 ** n)
      .toString(16)
      .padStart(n, "0");
  return `${hex(8)}-${hex(4)}-4${hex(3)}-a${hex(3)}-${hex(12)}`;
}

async function hashPayload(doc: unknown): Promise<string> {
  const raw = canonicalJson(doc);
  if (globalThis.crypto?.subtle) {
    const bytes = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
    return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  // Deterministic non-crypto fallback only for environments without Web Crypto.
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < raw.length; i++) {
    const c = raw.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return (h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0")).repeat(4);
}

export function classifyTransportError(err: unknown): LearningSyncErrorCode {
  const anyErr = err as { code?: unknown; status?: unknown; name?: unknown; message?: unknown } | null;
  const code = typeof anyErr?.code === "string" ? anyErr.code : "";
  const status = typeof anyErr?.status === "number" ? anyErr.status : 0;
  const name = typeof anyErr?.name === "string" ? anyErr.name : "";
  const msg = typeof anyErr?.message === "string" ? anyErr.message.toLowerCase() : "";

  if (
    code === "PT409" ||
    status === 409 ||
    msg.includes("conflict") ||
    msg === "stale" ||
    msg.includes("regression") ||
    msg.includes("shrink")
  ) {
    return "conflict";
  }
  if (
    status === 401 ||
    msg.includes("sign-in required") ||
    msg.includes("jwt") ||
    msg === "sign-in" ||
    msg === "identity" ||
    msg.includes("unauthorized") ||
    msg.includes("unauthenticated")
  ) {
    return "auth";
  }
  if (
    code === "42501" ||
    status === 403 ||
    msg.includes("permission denied") ||
    msg === "denied" ||
    msg.includes("forbidden")
  ) {
    return "permission";
  }
  if (
    status === 400 ||
    status === 422 ||
    code === "22P02" ||
    code === "23514" ||
    msg.includes("invalid ") ||
    msg.includes("unsupported ") ||
    msg.includes("unexpected ") ||
    msg.includes("immutable ")
  ) {
    return "validation";
  }
  if (
    name === "AbortError" ||
    name === "TimeoutError" ||
    name === "TypeError" ||
    status === 408 ||
    status === 429 ||
    (status >= 500 && status <= 599) ||
    msg.includes("network") ||
    msg.includes("timeout") ||
    msg.includes("fetch") ||
    msg.includes("reset") ||
    msg.includes("connection") ||
    msg.includes("offline")
  ) {
    return "network";
  }
  // Fail closed: unknown errors are not silently retried as network outages.
  return "validation";
}

export function validateThinkSyncPayload(
  raw: unknown,
): { ok: true; payload: ThinkSyncPayload } | { ok: false; reason: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || Object.getPrototypeOf(raw) !== Object.prototype) {
    return { ok: false, reason: "Think sync payload must be a plain object." };
  }
  const obj = raw as Record<string, unknown>;
  const keys = Object.keys(obj);
  if (keys.some((k) => RESERVED_KEYS.has(k))) {
    return { ok: false, reason: "Reserved key in think sync payload." };
  }
  if (!keys.every((k) => k === "version" || k === "tracks" || k === "eventIds")) {
    return { ok: false, reason: "Unexpected field in think sync payload." };
  }
  const { eventIds, ...bookOnly } = obj;
  try {
    validateBook(bookOnly);
  } catch (e) {
    return { ok: false, reason: (e as Error).message };
  }
  const book = bookOnly as Book;
  if (eventIds === undefined) {
    return { ok: true, payload: structuredClone(book) };
  }
  if (!eventIds || typeof eventIds !== "object" || Array.isArray(eventIds) || Object.getPrototypeOf(eventIds) !== Object.prototype) {
    return { ok: false, reason: "eventIds must be a plain object." };
  }
  const idMap = eventIds as Record<string, unknown>;
  const trackKeys = Object.keys(book.tracks).sort();
  const eventKeys = Object.keys(idMap).sort();
  if (JSON.stringify(trackKeys) !== JSON.stringify(eventKeys)) {
    return { ok: false, reason: "eventIds tracks must match recorded tracks." };
  }
  const cleaned: Record<string, string[]> = {};
  for (const k of trackKeys) {
    if (!ALLOWED_THINK_KEYS.has(k)) return { ok: false, reason: "Unsupported think track key." };
    const arr = idMap[k];
    if (!Array.isArray(arr) || arr.length !== book.tracks[k].length) {
      return { ok: false, reason: "eventIds length mismatch." };
    }
    const seen = new Set<string>();
    for (const id of arr) {
      if (typeof id !== "string" || !EVENT_ID_RE.test(id) || seen.has(id)) {
        return { ok: false, reason: "Invalid or duplicate event id." };
      }
      seen.add(id);
    }
    cleaned[k] = [...arr];
  }
  return { ok: true, payload: { ...structuredClone(book), eventIds: cleaned } };
}

export function validateTrackPayload<T>(
  track: LearningTrackKey,
  doc: unknown,
  expectedAccountOwner?: string,
): { ok: true; value: T } | { ok: false; code: "validation" | "owner_mismatch"; reason: string } {
  if (track === "rates-hour-v1") {
    const res = resumeRatesSession(doc);
    if (!res.ok) return { ok: false, code: "validation", reason: res.message };
    if (expectedAccountOwner && res.session.source.owner !== expectedAccountOwner) {
      return { ok: false, code: "owner_mismatch", reason: "Session owner does not match authenticated account." };
    }
    return { ok: true, value: res.session as T };
  }
  if (track === "think-v1") {
    const res = validateThinkSyncPayload(doc);
    if (!res.ok) return { ok: false, code: "validation", reason: res.reason };
    return { ok: true, value: res.payload as T };
  }
  return { ok: false, code: "validation", reason: "Unsupported learning track." };
}

function validateDisputeEnvelope(raw: unknown): LearningDisputeEnvelope | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || Object.getPrototypeOf(raw) !== Object.prototype) {
    return null;
  }
  const d = raw as Record<string, unknown>;
  const keys = Object.keys(d).sort().join(" ");
  if (keys !== "itemIds records slots status" || d.status !== "unresolved") return null;
  if (!Array.isArray(d.slots) || !d.slots.every((x) => typeof x === "string")) return null;
  if (!Array.isArray(d.itemIds) || !d.itemIds.every((x) => typeof x === "string")) return null;
  if (!Array.isArray(d.records)) return null;
  return {
    status: "unresolved",
    slots: [...d.slots],
    itemIds: [...d.itemIds],
    records: structuredClone(d.records) as LearningDisputeRecord[],
  };
}

export function applyDisputeReadback(
  state: RatesSession,
  dispute: LearningDisputeEnvelope | RatesDisputeInfo | null | undefined,
  atMs = state.lastAtMs,
): { evidence: RatesEvidence; view: RatesView } {
  const info: RatesDisputeInfo | null =
    dispute && dispute.status === "unresolved"
      ? { status: "unresolved", slots: [...dispute.slots], itemIds: [...dispute.itemIds] }
      : null;
  return {
    evidence: deriveRatesEvidence(state, atMs, { dispute: info }),
    view: deriveRatesView(state, atMs, { dispute: info }),
  };
}

export function validateEnvelope<T>(
  raw: unknown,
  expectedTrack: LearningTrackKey,
  expectedAccountOwner?: string,
): { ok: true; envelope: LearningEnvelope<T> } | { ok: false; reason: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || Object.getPrototypeOf(raw) !== Object.prototype) {
    return { ok: false, reason: "Envelope must be a plain object." };
  }
  const rec = raw as Record<string, unknown>;
  const keys = Object.keys(rec);
  const sorted = keys.sort().join(" ");
  if (keys.some((k) => RESERVED_KEYS.has(k)) || (sorted !== ENVELOPE_KEYS && sorted !== ENVELOPE_KEYS_DISPUTED)) {
    return { ok: false, reason: "Envelope has missing or unexpected fields." };
  }
  if (rec.track_key !== expectedTrack) return { ok: false, reason: "Envelope track mismatch." };
  if (rec.schema_version !== 1) return { ok: false, reason: "Envelope schema_version mismatch." };
  if (typeof rec.version !== "string" || !UUID_RE.test(rec.version)) {
    return { ok: false, reason: "Envelope version must be a UUID." };
  }
  if (typeof rec.updated !== "string" || !Number.isFinite(Date.parse(rec.updated))) {
    return { ok: false, reason: "Envelope updated timestamp is invalid." };
  }
  let dispute: LearningDisputeEnvelope | undefined;
  if (sorted === ENVELOPE_KEYS_DISPUTED) {
    const validatedDispute = validateDisputeEnvelope(rec.dispute);
    if (!validatedDispute) return { ok: false, reason: "Envelope dispute object is invalid." };
    dispute = validatedDispute;
  }
  const payload = validateTrackPayload<T>(expectedTrack, rec.state, expectedAccountOwner);
  if (!payload.ok) return { ok: false, reason: payload.reason };
  return {
    ok: true,
    envelope: {
      track_key: expectedTrack,
      schema_version: 1,
      version: rec.version,
      updated: rec.updated,
      state: payload.value,
      ...(dispute ? { dispute } : {}),
    },
  };
}

export function attachThinkEventIds(
  book: Book,
  existingEventIds: Record<string, string[]> = {},
  makeId: (trackId: string, index: number) => string = (trackId, index) => `${trackId}-ev-${index + 1}`,
): ThinkSyncPayload {
  validateBook(book);
  const eventIds: Record<string, string[]> = {};
  for (const [k, moves] of Object.entries(book.tracks)) {
    const prior = existingEventIds[k] ?? [];
    if (prior.length > moves.length) throw Error("Existing eventIds exceed track moves");
    const ids = [...prior];
    for (let i = prior.length; i < moves.length; i++) {
      ids.push(makeId(k, i));
    }
    eventIds[k] = ids;
  }
  const checked = validateThinkSyncPayload({ ...book, eventIds });
  if (!checked.ok) throw Error(checked.reason);
  return checked.payload;
}

export function rebindGuestRatesSession(
  guestSession: RatesSession,
  accountOwner: string,
): GuestCopyResult {
  if (!ACCOUNT_OWNER_RE.test(accountOwner)) {
    return { ok: false, code: "invalid_owner", reason: "Target owner must be an account:<id> identifier." };
  }
  const checked = resumeRatesSession(guestSession);
  if (!checked.ok) {
    return { ok: false, code: "invalid_session", reason: checked.message };
  }
  if (checked.session.source.owner !== "guest") {
    return { ok: false, code: "not_guest", reason: "Only a guest session may be copied into an account." };
  }
  const guestOriginal = structuredClone(checked.session);
  const accountCopy = structuredClone(checked.session);
  accountCopy.source = { ...accountCopy.source, owner: accountOwner };
  const verifiedCopy = resumeRatesSession(accountCopy);
  if (!verifiedCopy.ok) {
    return { ok: false, code: "invalid_session", reason: verifiedCopy.message };
  }
  return { ok: true, accountCopy: verifiedCopy.session, guestOriginal };
}

type MergeSlotResult =
  | { ok: true; slot: RatesPracticeSlot }
  | { ok: false; kind: LearningConflictKind };

function mergeSlot(
  a: RatesPracticeSlot,
  b: RatesPracticeSlot,
): MergeSlotResult {
  if (a.itemId !== b.itemId) return { ok: false, kind: "attempt_conflict" };
  if (a.openedAtMs !== null && b.openedAtMs !== null && (a.openedAtMs !== b.openedAtMs || a.openedDay !== b.openedDay)) {
    return { ok: false, kind: "attempt_conflict" };
  }
  if (a.firstAttempt !== null && b.firstAttempt !== null && !same(a.firstAttempt, b.firstAttempt)) {
    return { ok: false, kind: "attempt_conflict" };
  }
  if (a.retry !== null && b.retry !== null && !same(a.retry, b.retry)) {
    return { ok: false, kind: "attempt_conflict" };
  }
  const openedAtMs = a.openedAtMs ?? b.openedAtMs;
  const openedDay = a.openedDay ?? b.openedDay;
  const firstAttempt = a.firstAttempt ?? b.firstAttempt;
  const retry = a.retry ?? b.retry;
  const hintsUsed = Math.max(a.hintsUsed, b.hintsUsed) as 0 | 1 | 2;
  const revealed = a.revealed || b.revealed;
  // Symmetric split-reveal guard: an unanswered revealed branch and an answer
  // claiming no prior reveal have uncertain chronology and must conflict.
  if (
    firstAttempt &&
    !firstAttempt.revealedBeforeAnswer &&
    ((a.revealed && !a.firstAttempt) || (b.revealed && !b.firstAttempt))
  ) {
    return { ok: false, kind: "split_reveal" };
  }
  if (firstAttempt && firstAttempt.hintsUsed !== hintsUsed) {
    return { ok: false, kind: "split_hint" };
  }
  return {
    ok: true,
    slot: {
      itemId: a.itemId,
      openedDay,
      openedAtMs,
      hintsUsed,
      revealed,
      firstAttempt: firstAttempt ? structuredClone(firstAttempt) : null,
      retry: retry ? structuredClone(retry) : null,
    },
  };
}

export function mergeRatesSessions(
  localRaw: RatesSession,
  remoteRaw: RatesSession,
): LearningMergeResult<RatesSession> {
  const localCheck = resumeRatesSession(localRaw);
  const remoteCheck = resumeRatesSession(remoteRaw);
  if (!localCheck.ok || !remoteCheck.ok) {
    return {
      ok: false,
      code: "invalid",
      reason: "One or both rates sessions failed schema validation.",
      local: structuredClone(localRaw),
      remote: structuredClone(remoteRaw),
    };
  }
  const local = localCheck.session;
  const remote = remoteCheck.session;
  if (local.source.owner !== remote.source.owner) {
    return {
      ok: false,
      code: "owner_mismatch",
      reason: "Cannot merge sessions belonging to different owners.",
      local,
      remote,
    };
  }
  if (same(local, remote)) {
    return { ok: true, merged: local, source: "equal" };
  }
  if (
    local.sessionId !== remote.sessionId ||
    !same(local.source, remote.source) ||
    local.startedAtMs !== remote.startedAtMs ||
    local.startedDay !== remote.startedDay
  ) {
    return {
      ok: false,
      code: "conflict",
      reason: "Separate sessions or sources exist; keeping both copies for explicit choice.",
      local,
      remote,
    };
  }
  if (
    local.declaredGuess !== null &&
    remote.declaredGuess !== null &&
    local.declaredGuess !== remote.declaredGuess
  ) {
    return {
      ok: false,
      code: "conflict",
      reason: "Conflicting declared guesses; keeping both copies.",
      local,
      remote,
    };
  }
  const coachRes = mergeSlot(local.coach, remote.coach);
  const appRes = mergeSlot(local.application, remote.application);
  if (!coachRes.ok || !appRes.ok) {
    const disputedSlots: string[] = [];
    const disputedItemIds: string[] = [];
    let conflictKind: LearningConflictKind = "attempt_conflict";
    if (!coachRes.ok) {
      conflictKind = coachRes.kind;
      disputedSlots.push("coach");
      disputedItemIds.push(local.coach.itemId);
    }
    if (!appRes.ok) {
      if (appRes.kind === "split_reveal" || disputedSlots.length === 0) conflictKind = appRes.kind;
      disputedSlots.push("application");
      disputedItemIds.push(local.application.itemId);
    }
    return {
      ok: false,
      code: "conflict",
      conflictKind,
      disputedSlots,
      disputedItemIds: [...new Set(disputedItemIds)],
      reason:
        conflictKind === "split_reveal"
          ? "Uncertain reveal/answer chronology; both copies preserved and credit withheld until resolved."
          : conflictKind === "split_hint"
            ? "Conflicting hint/answer chronology; both copies preserved and credit withheld until resolved."
            : "Conflicting coach or application history; keeping both copies.",
      local,
      remote,
    };
  }
  const coach = coachRes.slot;
  const application = appRes.slot;
  const maxRev = Math.max(local.reviews.length, remote.reviews.length);
  const reviews: RatesPracticeSlot[] = [];
  for (let i = 0; i < maxRev; i++) {
    const a = local.reviews[i];
    const b = remote.reviews[i];
    if (!a) reviews.push(structuredClone(b));
    else if (!b) reviews.push(structuredClone(a));
    else {
      const m = mergeSlot(a, b);
      if (!m.ok) {
        return {
          ok: false,
          code: "conflict",
          conflictKind: m.kind,
          disputedSlots: [`review:${a.itemId}`],
          disputedItemIds: [a.itemId],
          reason:
            m.kind === "split_reveal"
              ? `Uncertain reveal/answer chronology in review ${a.itemId}; both copies preserved and credit withheld until resolved.`
              : m.kind === "split_hint"
                ? `Conflicting hint/answer chronology in review ${a.itemId}; both copies preserved and credit withheld until resolved.`
                : `Conflicting review slot ${i + 1}; keeping both copies.`,
          local,
          remote,
        };
      }
      reviews.push(m.slot);
    }
  }
  const localRank = local.reviews.length * 10 + STAGE_RANK[local.stage];
  const remoteRank = remote.reviews.length * 10 + STAGE_RANK[remote.stage];
  const dominant =
    local.seq !== remote.seq
      ? local.seq > remote.seq
        ? local
        : remote
      : localRank >= remoteRank
        ? local
        : remote;
  const exposure = {
    status:
      local.exposure.status === "unknown" || remote.exposure.status === "unknown"
        ? ("unknown" as const)
        : ("known" as const),
    priorItemIds: [...new Set([...local.exposure.priorItemIds, ...remote.exposure.priorItemIds])].sort(),
  };
  const seenActionIds = [...new Set([...local.seenActionIds, ...remote.seenActionIds])].slice(-64);
  const candidate: RatesSession = {
    ...structuredClone(dominant),
    exposure,
    declaredGuess: local.declaredGuess ?? remote.declaredGuess,
    coach,
    application,
    reviews,
    lastAtMs: Math.max(local.lastAtMs, remote.lastAtMs),
    lastDay: Math.max(local.lastDay, remote.lastDay),
    seq: Math.max(local.seq, remote.seq),
    seenActionIds,
  };
  const verified = resumeRatesSession(candidate);
  if (!verified.ok) {
    return {
      ok: false,
      code: "conflict",
      reason: "Merged session is inconsistent; keeping both copies.",
      local,
      remote,
    };
  }
  const source = same(verified.session, local)
    ? "local"
    : same(verified.session, remote)
      ? "remote"
      : "combined";
  return { ok: true, merged: verified.session, source };
}

export function mergeThinkPayloads(
  localRaw: ThinkSyncPayload,
  remoteRaw: ThinkSyncPayload,
): LearningMergeResult<ThinkSyncPayload> {
  const localCheck = validateThinkSyncPayload(localRaw);
  const remoteCheck = validateThinkSyncPayload(remoteRaw);
  if (!localCheck.ok || !remoteCheck.ok) {
    return {
      ok: false,
      code: "invalid",
      reason: "One or both think payloads failed schema validation.",
      local: structuredClone(localRaw),
      remote: structuredClone(remoteRaw),
    };
  }
  const local = localCheck.payload;
  const remote = remoteCheck.payload;
  if (same(local, remote)) {
    return { ok: true, merged: local, source: "equal" };
  }
  const tracks: Book["tracks"] = {};
  const hasEvents = Boolean(local.eventIds || remote.eventIds);
  const eventIds: Record<string, string[]> = {};
  const allKeys = [...new Set([...Object.keys(local.tracks), ...Object.keys(remote.tracks)])].sort();
  for (const k of allKeys) {
    const a = local.tracks[k];
    const b = remote.tracks[k];
    if (!a || !b) {
      const winner = a ? local : remote;
      tracks[k] = structuredClone(winner.tracks[k]);
      if (hasEvents) {
        if (!winner.eventIds?.[k]) {
          return {
            ok: false,
            code: "conflict",
            reason: `Legacy track ${k} lacks eventIds; attach stable IDs before combining.`,
            local,
            remote,
          };
        }
        eventIds[k] = [...winner.eventIds[k]];
      }
      continue;
    }
    const shorter = Math.min(a.length, b.length);
    for (let i = 0; i < shorter; i++) {
      if (!same(a[i], b[i])) {
        return {
          ok: false,
          code: "conflict",
          reason: `Divergent history in ${k} at event ${i + 1}; keeping both copies.`,
          local,
          remote,
        };
      }
      if (
        local.eventIds?.[k]?.[i] &&
        remote.eventIds?.[k]?.[i] &&
        local.eventIds[k][i] !== remote.eventIds[k][i]
      ) {
        return {
          ok: false,
          code: "conflict",
          reason: `Conflicting event identity in ${k} at event ${i + 1}; keeping both copies.`,
          local,
          remote,
        };
      }
    }
    const pickLocal =
      a.length !== b.length
        ? a.length > b.length
        : Boolean(local.eventIds?.[k]) || !remote.eventIds?.[k];
    tracks[k] = structuredClone(pickLocal ? a : b);
    if (hasEvents) {
      const pickedIds = pickLocal ? local.eventIds?.[k] : remote.eventIds?.[k];
      if (!pickedIds || pickedIds.length !== tracks[k].length) {
        return {
          ok: false,
          code: "conflict",
          reason: `Missing event identities in ${k}; keeping both copies.`,
          local,
          remote,
        };
      }
      eventIds[k] = [...pickedIds];
    }
  }
  const merged: ThinkSyncPayload = hasEvents ? { version: 1, tracks, eventIds } : { version: 1, tracks };
  const verified = validateThinkSyncPayload(merged);
  if (!verified.ok) {
    return {
      ok: false,
      code: "conflict",
      reason: verified.reason,
      local,
      remote,
    };
  }
  const source = same(verified.payload, local)
    ? "local"
    : same(verified.payload, remote)
      ? "remote"
      : "combined";
  return { ok: true, merged: verified.payload, source };
}

export async function saveWithRetry<T>(
  rpc: LearningSyncRpc,
  track: LearningTrackKey,
  doc: T,
  expectedVersion: string | null,
  requestId = createSyncRequestId(),
  maxAttempts = 3,
  expectedAccountOwner?: string,
): Promise<LearningSaveOutcome<T>> {
  if (!UUID_RE.test(requestId)) {
    return {
      ok: false,
      code: "validation",
      message: "Invalid sync request id.",
      requestId,
      attempts: 0,
    };
  }
  if (expectedVersion !== null && !UUID_RE.test(expectedVersion)) {
    return {
      ok: false,
      code: "validation",
      message: "Invalid expected version UUID.",
      requestId,
      attempts: 0,
    };
  }
  const validDoc = validateTrackPayload<T>(track, doc, expectedAccountOwner);
  if (!validDoc.ok) {
    return {
      ok: false,
      code: validDoc.code,
      message: validDoc.reason,
      requestId,
      attempts: 0,
    };
  }
  const limit = Math.max(1, Math.min(5, Math.floor(maxAttempts)));
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= limit; attempt++) {
    try {
      const rawEnvelope = await rpc.save<T>(track, validDoc.value, expectedVersion, requestId);
      const checked = validateEnvelope<T>(rawEnvelope, track, expectedAccountOwner);
      if (!checked.ok) {
        return {
          ok: false,
          code: "invalid_ack",
          message: checked.reason,
          requestId,
          attempts: attempt,
        };
      }
      if (!same(checked.envelope.state, validDoc.value)) {
        return {
          ok: false,
          code: "invalid_ack",
          message: "Server acknowledgement document did not match submitted payload.",
          requestId,
          attempts: attempt,
        };
      }
      return { ok: true, envelope: checked.envelope, requestId, attempts: attempt };
    } catch (err) {
      lastError = err;
      const code = classifyTransportError(err);
      if (code !== "network") {
        return {
          ok: false,
          code,
          message: (err as Error)?.message || `Sync failed (${code}).`,
          error: err,
          requestId,
          attempts: attempt,
        };
      }
    }
  }
  return {
    ok: false,
    code: "network",
    message: (lastError as Error)?.message || "Transient network failure.",
    error: lastError,
    requestId,
    attempts: limit,
  };
}

export function createMemoryMetaStore(): LearningSyncMetaStore {
  const map = new Map<string, LearningSyncMeta>();
  return {
    get: (k) => (map.has(k) ? structuredClone(map.get(k)) : undefined),
    set: (k, v) => {
      map.set(k, structuredClone(v));
    },
  };
}

export function createLearningSyncAdapter(options: {
  owner: string;
  transport: LearningSyncRpc;
  metaStore?: LearningSyncMetaStore;
  maxAttempts?: number;
}) {
  const { owner, transport } = options;
  if (!ACCOUNT_OWNER_RE.test(owner)) throw Error("Sync adapter requires an account:<id> owner.");
  const metaStore = options.metaStore ?? createMemoryMetaStore();
  const maxAttempts = options.maxAttempts ?? 3;

  async function loadMeta<T>(track: LearningTrackKey): Promise<LearningSyncMeta<T>> {
    const key = learningSyncMetaKey(owner, track);
    const raw = (await metaStore.get(key)) as LearningSyncMeta<T> | undefined;
    if (!raw) {
      return {
        schema: LEARNING_SYNC_META_SCHEMA,
        owner,
        track,
        lastSyncedVersion: null,
        lastSyncedAt: null,
        pending: null,
      };
    }
    if (
      raw.schema !== LEARNING_SYNC_META_SCHEMA ||
      raw.owner !== owner ||
      raw.track !== track ||
      (raw.lastSyncedVersion !== null && !UUID_RE.test(raw.lastSyncedVersion))
    ) {
      throw Error("Corrupt learning sync metadata.");
    }
    return structuredClone(raw);
  }

  async function saveMeta<T>(meta: LearningSyncMeta<T>): Promise<void> {
    const key = learningSyncMetaKey(owner, meta.track);
    await metaStore.set(key, structuredClone(meta) as LearningSyncMeta);
  }

  async function read<T extends RatesSession | ThinkSyncPayload>(
    track: LearningTrackKey,
  ): Promise<LearningReadOutcome<T>> {
    try {
      const raw = await transport.read<T>(track);
      if (raw === null) return { ok: true, envelope: null };
      const checked = validateEnvelope<T>(raw, track, owner);
      if (!checked.ok) {
        return { ok: false, code: "invalid_ack", message: checked.reason };
      }
      return { ok: true, envelope: checked.envelope };
    } catch (err) {
      const code = classifyTransportError(err);
      return {
        ok: false,
        code,
        message: (err as Error)?.message || `Read failed (${code}).`,
        error: err,
      };
    }
  }

  async function save<T extends RatesSession | ThinkSyncPayload>(
    track: LearningTrackKey,
    doc: T,
    opts: { expectedVersion?: string | null; requestId?: string } = {},
  ): Promise<LearningSaveOutcome<T>> {
    const validDoc = validateTrackPayload<T>(track, doc, owner);
    if (!validDoc.ok) {
      return {
        ok: false,
        code: validDoc.code,
        message: validDoc.reason,
        requestId: opts.requestId ?? "",
        attempts: 0,
      };
    }
    const meta = await loadMeta<T>(track);
    if (meta.conflict?.status === "unresolved") {
      return {
        ok: false,
        code: "conflict",
        message: "Unresolved learning conflict; resolve before saving new progress.",
        requestId: opts.requestId ?? "",
        attempts: 0,
      };
    }
    const payloadHash = await hashPayload(validDoc.value);

    // Reuse pending request identity across interrupted restarts for the exact same payload.
    let requestId: string;
    let expectedVersion: string | null;
    if (meta.pending) {
      if (meta.pending.payloadHash === payloadHash && same(meta.pending.doc, validDoc.value)) {
        requestId = meta.pending.requestId;
        expectedVersion = meta.pending.expectedVersion;
      } else {
        return {
          ok: false,
          code: "conflict",
          message: "A different pending sync request exists for this owner and track. Resolve or retry it first.",
          requestId: meta.pending.requestId,
          attempts: 0,
          pending: structuredClone(meta.pending),
        };
      }
    } else {
      requestId = opts.requestId ?? createSyncRequestId();
      expectedVersion = opts.expectedVersion !== undefined ? opts.expectedVersion : meta.lastSyncedVersion;
      meta.pending = {
        requestId,
        expectedVersion,
        payloadHash,
        doc: structuredClone(validDoc.value),
      };
      await saveMeta(meta);
    }

    const res = await saveWithRetry<T>(
      transport,
      track,
      validDoc.value,
      expectedVersion,
      requestId,
      maxAttempts,
      owner,
    );
    if (res.ok) {
      meta.lastSyncedVersion = res.envelope.version;
      meta.lastSyncedAt = res.envelope.updated;
      meta.pending = null;
      await saveMeta(meta);
      return res;
    }
    if (res.code === "network") {
      // Preserve pending request identity so a later retry/restart stays idempotent.
      return { ...res, pending: structuredClone(meta.pending) };
    }
    // Terminal server response (conflict/auth/permission/validation/invalid_ack): clear pending
    // only on validation/conflict? Keep pending on auth/permission so re-auth can retry cleanly!
    if (res.code === "validation" || res.code === "conflict" || res.code === "invalid_ack") {
      meta.pending = null;
      await saveMeta(meta);
    }
    return { ...res, pending: meta.pending ? structuredClone(meta.pending) : null };
  }

  async function restore<T extends RatesSession | ThinkSyncPayload>(
    track: LearningTrackKey,
    localDoc: T | null,
  ): Promise<LearningRestoreOutcome<T>> {
    const remoteRes = await read<T>(track);
    if (!remoteRes.ok) {
      return {
        ok: false,
        code: remoteRes.code,
        message: remoteRes.message,
        local: localDoc ? structuredClone(localDoc) : null,
        remote: null,
        remoteVersion: null,
      };
    }
    const remoteEnv = remoteRes.envelope;
    if (remoteEnv?.dispute?.status === "unresolved") {
      const meta = await loadMeta<T>(track);
      meta.lastSyncedVersion = remoteEnv.version;
      meta.lastSyncedAt = remoteEnv.updated;
      meta.pending = null;
      meta.conflict = structuredClone(remoteEnv.dispute);
      await saveMeta(meta);
      const withheld =
        track === "rates-hour-v1"
          ? applyDisputeReadback(remoteEnv.state as RatesSession, remoteEnv.dispute)
          : null;
      if (localDoc !== null && !same(localDoc, remoteEnv.state)) {
        return {
          ok: false,
          code: "conflict",
          conflictKind: remoteEnv.dispute.records.at(-1)?.kind ?? "history_conflict",
          disputedSlots: [...remoteEnv.dispute.slots],
          disputedItemIds: [...remoteEnv.dispute.itemIds],
          status: "unresolved",
          message: "Unresolved learning conflict on server; both copies preserved until resolved.",
          local: structuredClone(localDoc),
          remote: remoteEnv.state,
          remoteVersion: remoteEnv.version,
          serverFlagged: true,
          dispute: remoteEnv.dispute,
          withheldEvidence: withheld?.evidence ?? null,
        };
      }
      return {
        ok: true,
        action: "download",
        state: remoteEnv.state,
        version: remoteEnv.version,
        dispute: remoteEnv.dispute,
        withheldEvidence: withheld?.evidence ?? null,
        withheldView: withheld?.view ?? null,
      };
    }
    if (localDoc === null) {
      if (!remoteEnv) return { ok: true, action: "none", state: null, version: null };
      const meta = await loadMeta<T>(track);
      meta.lastSyncedVersion = remoteEnv.version;
      meta.lastSyncedAt = remoteEnv.updated;
      meta.pending = null;
      meta.conflict = null;
      await saveMeta(meta);
      return { ok: true, action: "download", state: remoteEnv.state, version: remoteEnv.version };
    }
    const localValid = validateTrackPayload<T>(track, localDoc, owner);
    if (!localValid.ok) {
      return {
        ok: false,
        code: localValid.code,
        message: localValid.reason,
        local: structuredClone(localDoc),
        remote: remoteEnv?.state ?? null,
        remoteVersion: remoteEnv?.version ?? null,
      };
    }
    if (!remoteEnv) {
      return { ok: true, action: "upload", state: localValid.value, version: null };
    }
    const merged =
      track === "rates-hour-v1"
        ? (mergeRatesSessions(
            localValid.value as RatesSession,
            remoteEnv.state as RatesSession,
          ) as LearningMergeResult<T>)
        : (mergeThinkPayloads(
            localValid.value as ThinkSyncPayload,
            remoteEnv.state as ThinkSyncPayload,
          ) as LearningMergeResult<T>);
    if (!merged.ok) {
      const slots = merged.disputedSlots ?? [];
      const itemIds = merged.disputedItemIds ?? [];
      const kind: LearningConflictKind = merged.conflictKind ?? "attempt_conflict";
      let serverFlagged = false;
      let dispute: LearningDisputeEnvelope | null = null;
      if (merged.code === "conflict") {
        const record: LearningDisputeRecord = {
          kind,
          slots,
          itemIds,
          local: localValid.value,
          remote: remoteEnv.state,
        };
        dispute = {
          status: "unresolved",
          slots,
          itemIds,
          records: [record],
        };
        const meta = await loadMeta<T>(track);
        meta.lastSyncedVersion = remoteEnv.version;
        meta.lastSyncedAt = remoteEnv.updated;
        meta.conflict = structuredClone(dispute);
        if (transport.flagConflict && slots.length > 0) {
          try {
            const rawFlagged = await transport.flagConflict<T>(
              track,
              remoteEnv.version,
              { kind, slots, itemIds, local: localValid.value, remote: remoteEnv.state },
              createSyncRequestId(),
            );
            const checked = validateEnvelope<T>(rawFlagged, track, owner);
            if (checked.ok && checked.envelope.dispute?.status === "unresolved") {
              serverFlagged = true;
              dispute = checked.envelope.dispute;
              meta.lastSyncedVersion = checked.envelope.version;
              meta.lastSyncedAt = checked.envelope.updated;
              meta.conflict = structuredClone(dispute);
            }
          } catch {
            // Retain local quarantine even if server flag fails transiently.
          }
        }
        await saveMeta(meta);
      }
      const withheld =
        track === "rates-hour-v1" && dispute
          ? applyDisputeReadback(remoteEnv.state as RatesSession, dispute)
          : null;
      return {
        ok: false,
        code: merged.code === "owner_mismatch" ? "owner_mismatch" : merged.code === "invalid" ? "validation" : "conflict",
        conflictKind: merged.conflictKind,
        disputedSlots: slots,
        disputedItemIds: itemIds,
        status: dispute ? "unresolved" : undefined,
        message: merged.reason,
        local: localValid.value,
        remote: remoteEnv.state,
        remoteVersion: remoteEnv.version,
        serverFlagged,
        dispute,
        withheldEvidence: withheld?.evidence ?? null,
      };
    }
    if (merged.source === "equal") {
      const meta = await loadMeta<T>(track);
      meta.lastSyncedVersion = remoteEnv.version;
      meta.lastSyncedAt = remoteEnv.updated;
      meta.pending = null;
      await saveMeta(meta);
      return { ok: true, action: "none", state: merged.merged, version: remoteEnv.version };
    }
    if (merged.source === "remote") {
      const meta = await loadMeta<T>(track);
      meta.lastSyncedVersion = remoteEnv.version;
      meta.lastSyncedAt = remoteEnv.updated;
      meta.pending = null;
      await saveMeta(meta);
      return { ok: true, action: "download", state: merged.merged, version: remoteEnv.version };
    }
    return { ok: true, action: merged.source === "local" ? "upload" : "combined", state: merged.merged, version: remoteEnv.version };
  }

    return {
    owner,
    read,
    save,
    restore,
    loadMeta,
    resolveConflict: async (
      track: LearningTrackKey,
      resolution: "keep_quarantined" | "acknowledge_assisted" | "confirm_answer_first",
      expectedVersion?: string,
    ) => {
      const meta = await loadMeta(track);
      if (resolution === "confirm_answer_first") {
        return { ok: false as const, code: "conflict" as const, message: "Independent credit requires verified chronology." };
      }
      const targetVersion = expectedVersion ?? meta.lastSyncedVersion;
      if (!transport.resolveConflict || !targetVersion) {
        return { ok: false as const, code: "conflict" as const, message: "No server resolution transport or version available." };
      }
      const raw = await transport.resolveConflict(track, targetVersion, { resolution }, createSyncRequestId());
      const checked = validateEnvelope(raw, track, owner);
      if (!checked.ok) return { ok: false as const, code: "invalid_ack" as const, message: checked.reason };
      meta.lastSyncedVersion = checked.envelope.version;
      meta.lastSyncedAt = checked.envelope.updated;
      meta.conflict = checked.envelope.dispute ?? null;
      await saveMeta(meta);
      return { ok: true as const, envelope: checked.envelope };
    },
    clearPending: async (track: LearningTrackKey) => {
      const meta = await loadMeta(track);
      meta.pending = null;
      await saveMeta(meta);
    },
  };
}
