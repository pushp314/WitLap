import test from "node:test";
import assert from "node:assert/strict";
import {
  advanceRatesSession,
  createRatesSession,
} from "../src/think/rates.ts";
import { emptyBook, record } from "../src/think/engine.ts";
import {
  LEARNING_SYNC_META_PREFIX,
  attachThinkEventIds,
  classifyTransportError,
  createLearningSyncAdapter,
  createMemoryMetaStore,
  createSyncRequestId,
  learningSyncMetaKey,
  mergeRatesSessions,
  mergeThinkPayloads,
  rebindGuestRatesSession,
  saveWithRetry,
  validateEnvelope,
  validateThinkSyncPayload,
} from "../src/rc/learning-sync.ts";

const mustOk = (r) => {
  assert.equal(r.ok, true, JSON.stringify(r));
  return r.session;
};

const T0 = Date.parse("2026-12-31T18:25:00Z");
const T1 = Date.parse("2026-12-31T18:30:00Z");

const validEnv = (track, state, version = "50000000-0000-4000-8000-000000000001") => ({
  track_key: track,
  schema_version: 1,
  version,
  updated: new Date(T0).toISOString(),
  state,
});

test("Guest-to-account copy rebinds owner explicitly and preserves guest original unchanged", () => {
  const guest = mustOk(createRatesSession({ owner: "guest", atMs: T0, sessionId: "guest-copy-0001" }));
  const before = JSON.stringify(guest);
  const res = rebindGuestRatesSession(guest, "account:user-a");
  assert.equal(res.ok, true);
  assert.equal(res.accountCopy.source.owner, "account:user-a");
  assert.equal(res.guestOriginal.source.owner, "guest");
  assert.equal(JSON.stringify(guest), before);

  // Refuses copying an account session into another account (A -> B isolation)
  const cross = rebindGuestRatesSession(res.accountCopy, "account:user-b");
  assert.equal(cross.ok, false);
  assert.equal(cross.code, "not_guest");

  // Refuses non-account targets
  assert.equal(rebindGuestRatesSession(guest, "guest").code, "invalid_owner");
  assert.equal(rebindGuestRatesSession(guest, "bad owner").code, "invalid_owner");
});

test("mergeRatesSessions merges legitimate progress/review completion, tie-breaks stage rank, and preserves both copies on conflict", () => {
  let base = mustOk(createRatesSession({ owner: "account:a", atMs: T0, sessionId: "merge-rates-0001" }));
  base = mustOk(advanceRatesSession(base, { type: "declare_guess", value: "smaller", atMs: T0 + 10 }));
  base = mustOk(advanceRatesSession(base, { type: "submit_answer", value: "40", atMs: T0 + 20 }));
  base = mustOk(advanceRatesSession(base, { type: "continue", atMs: T0 + 30 }));
  base = mustOk(advanceRatesSession(base, { type: "submit_answer", value: "27", atMs: T0 + 40 }));
  base = mustOk(advanceRatesSession(base, { type: "continue", atMs: T0 + 50 }));
  base = mustOk(advanceRatesSession(base, { type: "start_review", atMs: T1 }));

  const finished = mustOk(advanceRatesSession(base, { type: "submit_answer", value: "36", atMs: T1 + 10 }));
  const m = mergeRatesSessions(base, finished);
  assert.equal(m.ok, true);
  assert.equal(m.merged.reviews[0].firstAttempt?.submitted, "36");
  assert.equal(m.source, "remote");

  // Same seq tie-break prefers higher stage rank (review_feedback over paused review)
  const pausedOpen = mustOk(advanceRatesSession(base, { type: "pause", atMs: T1 + 10 }));
  assert.equal(pausedOpen.seq, finished.seq);
  const tie = mergeRatesSessions(pausedOpen, finished);
  assert.equal(tie.ok, true);
  assert.equal(tie.merged.stage, "review_feedback");
  assert.equal(tie.merged.reviews[0].firstAttempt?.submitted, "36");

  // Divergent review attempts conflict and retain BOTH copies
  const divergent = mustOk(advanceRatesSession(base, { type: "submit_answer", value: "24", atMs: T1 + 10 }));
  const c = mergeRatesSessions(finished, divergent);
  assert.equal(c.ok, false);
  assert.equal(c.code, "conflict");
  assert.equal(c.local.reviews[0].firstAttempt?.submitted, "36");
  assert.equal(c.remote.reviews[0].firstAttempt?.submitted, "24");

  // Different owners never merge
  const otherOwner = mustOk(createRatesSession({ owner: "account:b", atMs: T0, sessionId: "merge-rates-0001" }));
  assert.equal(mergeRatesSessions(base, otherOwner).code, "owner_mismatch");
});

test("mergeThinkPayloads validates schema, upgrades equal legacy book with eventIds, and refuses divergent histories", () => {
  let b1 = record(emptyBook(), "times25", [20818, "begin"]);
  b1 = record(b1, "times25", [20818, "answer", 1200, 3]);
  const p1 = attachThinkEventIds(b1);

  // Equal legacy book without eventIds adopts stable remote eventIds cleanly
  const upgraded = mergeThinkPayloads(b1, p1);
  assert.equal(upgraded.ok, true);
  assert.deepEqual(upgraded.merged.eventIds, p1.eventIds);

  let b2 = record(b1, "times25", [20818, "next"]);
  const p2 = attachThinkEventIds(b2, p1.eventIds);

  const merged = mergeThinkPayloads(p1, p2);
  assert.equal(merged.ok, true);
  assert.equal(merged.merged.tracks.times25.length, 3);
  assert.deepEqual(merged.merged.eventIds?.times25.slice(0, 2), p1.eventIds?.times25);

  // Separate lesson tracks on two devices combine cleanly
  let otherTrack = record(emptyBook(), "times5", [20818, "begin"]);
  const pOther = attachThinkEventIds(otherTrack);
  const combined = mergeThinkPayloads(p1, pOther);
  assert.equal(combined.ok, true);
  assert.equal(combined.source, "combined");
  assert.ok(combined.merged.tracks.times25 && combined.merged.tracks.times5);

  // Divergent move retains both copies
  let bFork = record(emptyBook(), "times25", [20818, "begin"]);
  bFork = record(bFork, "times25", [20818, "answer", 999, 3]);
  const pFork = attachThinkEventIds(bFork, p1.eventIds);
  const conflict = mergeThinkPayloads(p1, pFork);
  assert.equal(conflict.ok, false);
  assert.equal(conflict.code, "conflict");

  // Extra fields and duplicate eventIds rejected
  assert.equal(validateThinkSyncPayload({ ...p1, email: "x@example.invalid" }).ok, false);
  assert.equal(
    validateThinkSyncPayload({ ...p1, eventIds: { times25: ["same", "same"] } }).ok,
    false,
  );
});

test("saveWithRetry retries only transient network failures, classifies errors strictly, and validates full acknowledgement", async () => {
  const session = mustOk(createRatesSession({ owner: "account:a", atMs: T0, sessionId: "retry-sync-00001" }));
  const reqId = createSyncRequestId();

  // Transient error retries with identical requestId
  const seen = [];
  let calls = 0;
  const transientRpc = {
    async read() { return null; },
    async save(track, doc, _expectedVersion, id) {
      calls++;
      seen.push(id);
      if (calls === 1) throw Error("network reset");
      return validEnv(track, doc);
    },
  };
  const okRes = await saveWithRetry(transientRpc, "rates-hour-v1", session, null, reqId, 3, "account:a");
  assert.equal(okRes.ok, true);
  assert.equal(okRes.attempts, 2);
  assert.deepEqual(seen, [reqId, reqId]);

  // Non-transient failures MUST stop on attempt 1 and NEVER be labelled "network"
  const nonTransient = [
    [Object.assign(Error("conflict"), { code: "PT409" }), "conflict"],
    [Object.assign(Error("sign-in required"), { status: 401 }), "auth"],
    [Object.assign(Error("permission denied"), { code: "42501" }), "permission"],
    [Object.assign(Error("invalid rates learning state"), { status: 400 }), "validation"],
    [Error("unexpected mystery fault"), "validation"],
  ];
  for (const [err, expectedCode] of nonTransient) {
    assert.equal(classifyTransportError(err), expectedCode);
    let n = 0;
    const rpc = {
      async read() { return null; },
      async save() {
        n++;
        throw err;
      },
    };
    const r = await saveWithRetry(rpc, "rates-hour-v1", session, null, reqId, 3, "account:a");
    assert.equal(r.ok, false);
    assert.equal(r.code, expectedCode);
    assert.equal(n, 1);
  }

  // Client-side validation fails before transport call (0 attempts)
  let hit = 0;
  const neverRpc = {
    async read() { hit++; return null; },
    async save() { hit++; return validEnv("rates-hour-v1", session); },
  };
  assert.equal(
    (await saveWithRetry(neverRpc, "rates-hour-v1", session, null, reqId, 3, "account:b")).code,
    "owner_mismatch",
  );
  assert.equal(
    (await saveWithRetry(neverRpc, "rates-hour-v1", { ...session, bad: true }, null, reqId, 3, "account:a")).code,
    "validation",
  );
  assert.equal(hit, 0);

  // Full acknowledgement validation checks track, schema_version, UUID version, updated, extra keys and doc
  assert.equal(validateEnvelope(validEnv("think-v1", session), "rates-hour-v1").ok, false);
  assert.equal(validateEnvelope({ ...validEnv("rates-hour-v1", session), schema_version: 2 }, "rates-hour-v1").ok, false);
  assert.equal(validateEnvelope({ ...validEnv("rates-hour-v1", session), version: "not-a-uuid" }, "rates-hour-v1").ok, false);
  assert.equal(validateEnvelope({ ...validEnv("rates-hour-v1", session), updated: "bad-date" }, "rates-hour-v1").ok, false);
  assert.equal(validateEnvelope({ ...validEnv("rates-hour-v1", session), owner: "account:a" }, "rates-hour-v1").ok, false);

  const badAckRpc = {
    async read() { return null; },
    async save(track) { return validEnv(track, { ...session, seq: 99 }); },
  };
  const ackRes = await saveWithRetry(badAckRpc, "rates-hour-v1", session, null, reqId, 2, "account:a");
  assert.equal(ackRes.ok, false);
  assert.equal(ackRes.code, "invalid_ack");
});

test("createLearningSyncAdapter scopes sync metadata per owner/track and reuses pending requestId across interrupted restart", async () => {
  assert.equal(learningSyncMetaKey("account:a", "rates-hour-v1"), LEARNING_SYNC_META_PREFIX + "account:a:rates-hour-v1");
  assert.notEqual(
    learningSyncMetaKey("account:a", "rates-hour-v1"),
    learningSyncMetaKey("account:a", "think-v1"),
  );
  assert.notEqual(
    learningSyncMetaKey("account:a", "rates-hour-v1"),
    learningSyncMetaKey("account:b", "rates-hour-v1"),
  );

  const metaStore = createMemoryMetaStore();
  const s1 = mustOk(createRatesSession({ owner: "account:a", atMs: T0, sessionId: "restart-sync-0001" }));
  const s2 = mustOk(advanceRatesSession(s1, { type: "declare_guess", value: "unsure", atMs: T0 + 10 }));
  const ids = [];

  const offlineTransport = {
    async read() { return null; },
    async save(_track, _doc, _exp, reqId) {
      ids.push(reqId);
      throw Error("connection reset");
    },
  };
  const beforeRestart = createLearningSyncAdapter({ owner: "account:a", transport: offlineTransport, metaStore, maxAttempts: 1 });
  const failRes = await beforeRestart.save("rates-hour-v1", s1);
  assert.equal(failRes.ok, false);
  assert.equal(failRes.code, "network");
  assert.equal(failRes.pending?.requestId, ids[0]);

  // After simulated restart, a different payload is blocked until pending is resolved
  const afterRestartBlock = createLearningSyncAdapter({ owner: "account:a", transport: offlineTransport, metaStore, maxAttempts: 1 });
  const blocked = await afterRestartBlock.save("rates-hour-v1", s2);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.code, "conflict");
  assert.equal(blocked.requestId, ids[0]);

  // Retrying the exact same payload after restart reuses the persisted requestId
  const onlineTransport = {
    async read() { return null; },
    async save(track, doc, _exp, reqId) {
      ids.push(reqId);
      return validEnv(track, doc);
    },
  };
  const afterRestartOk = createLearningSyncAdapter({ owner: "account:a", transport: onlineTransport, metaStore, maxAttempts: 1 });
  const recovered = await afterRestartOk.save("rates-hour-v1", s1);
  assert.equal(recovered.ok, true);
  assert.equal(ids[1], ids[0]);
  assert.equal((await afterRestartOk.loadMeta("rates-hour-v1")).pending, null);
});

test("Non-sequential review histories validate, merge and preserve conflicts across devices", () => {
  let base = mustOk(
    createRatesSession({
      owner: "account:a",
      atMs: T0,
      sessionId: "nonseq-merge-0001",
      priorExposure: { status: "known", itemIds: ["SYNTH-RATE-REV-1"] },
    }),
  );
  base = mustOk(advanceRatesSession(base, { type: "declare_guess", value: "smaller", atMs: T0 + 10 }));
  base = mustOk(advanceRatesSession(base, { type: "submit_answer", value: "40", atMs: T0 + 20 }));
  base = mustOk(advanceRatesSession(base, { type: "continue", atMs: T0 + 30 }));
  base = mustOk(advanceRatesSession(base, { type: "submit_answer", value: "27", atMs: T0 + 40 }));
  base = mustOk(advanceRatesSession(base, { type: "continue", atMs: T0 + 50 }));
  const opened = mustOk(advanceRatesSession(base, { type: "start_review", atMs: T1 }));
  assert.equal(opened.reviews[0].itemId, "SYNTH-RATE-REV-2");

  const answered = mustOk(advanceRatesSession(opened, { type: "submit_answer", value: "28", atMs: T1 + 10 }));
  const merged = mergeRatesSessions(opened, answered);
  assert.equal(merged.ok, true);
  assert.equal(merged.merged.reviews[0].itemId, "SYNTH-RATE-REV-2");
  assert.equal(merged.merged.reviews[0].firstAttempt?.independentSuccess, true);

  // Conflicting review itemId at slot 0 keeps both copies for explicit resolution
  const forked = structuredClone(opened);
  forked.reviews[0].itemId = "SYNTH-RATE-REV-3";
  const conflict = mergeRatesSessions(opened, forked);
  assert.equal(conflict.ok, false);
  assert.equal(conflict.code, "conflict");
  assert.equal(conflict.local.reviews[0].itemId, "SYNTH-RATE-REV-2");
  assert.equal(conflict.remote.reviews[0].itemId, "SYNTH-RATE-REV-3");
});
