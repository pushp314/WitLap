// Pure opt-in cross-device learning sync adapter for rates-hour-v1 and think-v1.
// Kept separate from the active UI until Rafael completes integration review.
// Preserves Daily Lap/Focus rc1_backups, owner isolation, immutability and guest copies.
import {
  resumeRatesSession,
  type RatesPracticeSlot,
  type RatesSession,
} from "../think/rates.ts";
import { validateBook, type Book } from "../think/engine.ts";

export const LEARNING_TRACKS = ["rates-hour-v1", "think-v1"] as const;
export type LearningTrackKey = (typeof LEARNING_TRACKS)[number];

export type ThinkSyncPayload = Book & {
  eventIds?: Record<string, string[]>;
};

export type LearningEnvelope<T = RatesSession | ThinkSyncPayload> = {
  track_key: LearningTrackKey;
  schema_version: 1;
  version: string;
  updated: string;
  state: T;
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
};

export type LearningMergeResult<T> =
  | { ok: true; merged: T; source: "equal" | "local" | "remote" | "combined" }
  | { ok: false; code: "conflict" | "owner_mismatch" | "invalid"; reason: string; local: T; remote: T };

export type GuestCopyResult =
  | { ok: true; accountCopy: RatesSession; guestOriginal: RatesSession }
  | { ok: false; code: "invalid_owner" | "invalid_session" | "not_guest"; reason: string };

const ACCOUNT_OWNER_RE = /^account:[A-Za-z0-9_-]{1,128}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EVENT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const ALLOWED_THINK_KEYS = new Set(["times25", "times5", "times50", "times99"]);
const RESERVED_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const canonical = (v: unknown): string =>
  Array.isArray(v)
    ? "[" + v.map(canonical).join(",") + "]"
    : v && typeof v === "object"
      ? "{" +
        Object.keys(v as Record<string, unknown>)
          .sort()
          .map((k) => JSON.stringify(k) + ":" + canonical((v as Record<string, unknown>)[k]))
          .join(",") +
        "}"
      : JSON.stringify(v);

const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);

export function createSyncRequestId(): string {
  const rand = globalThis.crypto?.randomUUID?.();
  if (typeof rand === "string" && UUID_RE.test(rand)) return rand;
  const hex = (n: number) =>
    Math.floor(Math.random() * 16 ** n)
      .toString(16)
      .padStart(n, "0");
  return `${hex(8)}-${hex(4)}-4${hex(3)}-a${hex(3)}-${hex(12)}`;
}

export function validateThinkSyncPayload(raw: unknown): { ok: true; payload: ThinkSyncPayload } | { ok: false; reason: string } {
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

function mergeSlot(
  a: RatesPracticeSlot,
  b: RatesPracticeSlot,
): RatesPracticeSlot | null {
  if (a.itemId !== b.itemId) return null;
  if (a.openedAtMs !== null && b.openedAtMs !== null && (a.openedAtMs !== b.openedAtMs || a.openedDay !== b.openedDay)) {
    return null;
  }
  if (a.firstAttempt !== null && b.firstAttempt !== null && !same(a.firstAttempt, b.firstAttempt)) {
    return null;
  }
  if (a.retry !== null && b.retry !== null && !same(a.retry, b.retry)) {
    return null;
  }
  const openedAtMs = a.openedAtMs ?? b.openedAtMs;
  const openedDay = a.openedDay ?? b.openedDay;
  const firstAttempt = a.firstAttempt ?? b.firstAttempt;
  const retry = a.retry ?? b.retry;
  const hintsUsed = Math.max(a.hintsUsed, b.hintsUsed) as 0 | 1 | 2;
  const revealed = a.revealed || b.revealed;
  if (firstAttempt && firstAttempt.hintsUsed !== hintsUsed) return null;
  return {
    itemId: a.itemId,
    openedDay,
    openedAtMs,
    hintsUsed,
    revealed,
    firstAttempt: firstAttempt ? structuredClone(firstAttempt) : null,
    retry: retry ? structuredClone(retry) : null,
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
  const coach = mergeSlot(local.coach, remote.coach);
  const application = mergeSlot(local.application, remote.application);
  if (!coach || !application) {
    return {
      ok: false,
      code: "conflict",
      reason: "Conflicting coach or application history; keeping both copies.",
      local,
      remote,
    };
  }
  const maxRev = Math.max(local.reviews.length, remote.reviews.length);
  const reviews: RatesPracticeSlot[] = [];
  for (let i = 0; i < maxRev; i++) {
    const a = local.reviews[i];
    const b = remote.reviews[i];
    if (!a) reviews.push(structuredClone(b));
    else if (!b) reviews.push(structuredClone(a));
    else {
      const m = mergeSlot(a, b);
      if (!m) {
        return {
          ok: false,
          code: "conflict",
          reason: `Conflicting review slot ${i + 1}; keeping both copies.`,
          local,
          remote,
        };
      }
      reviews.push(m);
    }
  }
  const dominant = local.seq >= remote.seq ? local : remote;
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
        eventIds[k] = winner.eventIds?.[k] ? [...winner.eventIds[k]] : [];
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
    const pickLocal = a.length >= b.length;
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
): Promise<{ ok: true; envelope: LearningEnvelope<T>; requestId: string; attempts: number } | { ok: false; code: "conflict" | "network"; error: unknown; requestId: string; attempts: number }> {
  if (!UUID_RE.test(requestId)) {
    throw Error("Invalid sync request id");
  }
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const envelope = await rpc.save<T>(track, doc, expectedVersion, requestId);
      if (!envelope.version || !same(envelope.state, doc)) {
        return {
          ok: false,
          code: "conflict",
          error: Error("Server acknowledgement did not match submitted payload."),
          requestId,
          attempts: attempt,
        };
      }
      return { ok: true, envelope, requestId, attempts: attempt };
    } catch (err) {
      lastError = err;
      const msg = (err as Error)?.message ?? "";
      if (msg === "stale" || msg === "conflict" || (err as { code?: string })?.code === "PT409") {
        return { ok: false, code: "conflict", error: err, requestId, attempts: attempt };
      }
    }
  }
  return { ok: false, code: "network", error: lastError, requestId, attempts: maxAttempts };
}
