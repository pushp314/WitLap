import test from "node:test";
import assert from "node:assert/strict";
import {
  advanceRatesSession,
  createRatesSession,
} from "../src/think/rates.ts";
import { emptyBook, record } from "../src/think/engine.ts";
import {
  attachThinkEventIds,
  createSyncRequestId,
  mergeRatesSessions,
  mergeThinkPayloads,
  rebindGuestRatesSession,
  saveWithRetry,
  validateThinkSyncPayload,
} from "../src/rc/learning-sync.ts";

const mustOk = (r) => {
  assert.equal(r.ok, true, JSON.stringify(r));
  return r.session;
};

const T0 = Date.parse("2026-12-31T18:25:00Z");
const T1 = Date.parse("2026-12-31T18:30:00Z");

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

test("mergeRatesSessions merges legitimate progress/review completion and preserves both copies on conflict", () => {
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

test("mergeThinkPayloads validates schema, preserves stable eventIds and refuses divergent histories", () => {
  let b1 = record(emptyBook(), "times25", [20818, "begin"]);
  b1 = record(b1, "times25", [20818, "answer", 1200, 3]);
  const p1 = attachThinkEventIds(b1);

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

test("saveWithRetry recovers from dropped response using one stable requestId and stops on PT409 conflict", async () => {
  const session = mustOk(createRatesSession({ owner: "account:a", atMs: T0, sessionId: "retry-sync-00001" }));
  const seen = [];
  let calls = 0;
  const reqId = createSyncRequestId();
  const rpc = {
    async read() {
      return null;
    },
    async save(track, doc, expectedVersion, id) {
      calls++;
      seen.push(id);
      if (calls === 1) throw Error("network reset");
      return {
        track_key: track,
        schema_version: 1,
        version: "50000000-0000-4000-8000-000000000001",
        updated: new Date(T0).toISOString(),
        state: doc,
      };
    },
  };
  const okRes = await saveWithRetry(rpc, "rates-hour-v1", session, null, reqId, 3);
  assert.equal(okRes.ok, true);
  assert.equal(okRes.attempts, 2);
  assert.deepEqual(seen, [reqId, reqId]);

  // PT409 stops immediately without retrying
  let conflictCalls = 0;
  const conflictRpc = {
    async read() {
      return null;
    },
    async save() {
      conflictCalls++;
      const err = Object.assign(Error("conflict"), { code: "PT409" });
      throw err;
    },
  };
  const cRes = await saveWithRetry(conflictRpc, "rates-hour-v1", session, "old", reqId, 3);
  assert.equal(cRes.ok, false);
  assert.equal(cRes.code, "conflict");
  assert.equal(conflictCalls, 1);

  // Mismatched server acknowledgement fails closed
  const badAckRpc = {
    async read() {
      return null;
    },
    async save(track) {
      return {
        track_key: track,
        schema_version: 1,
        version: "50000000-0000-4000-8000-000000000002",
        updated: new Date(T0).toISOString(),
        state: { ...session, seq: 99 },
      };
    },
  };
  const ackRes = await saveWithRetry(badAckRpc, "rates-hour-v1", session, null, reqId, 2);
  assert.equal(ackRes.ok, false);
  assert.equal(ackRes.code, "conflict");
});
