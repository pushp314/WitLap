import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import {
  SYNTHETIC_REVIEW_PROBLEMS,
  advanceRatesSession,
  classifyRevealChronology,
  createRatesSession,
  deriveRatesEvidence,
  deriveRatesView,
  resumeRatesSession,
} from "../src/think/rates.ts";
import { RatesStore } from "../src/think/rates-device.ts";
import {
  createLearningSyncAdapter,
  createMemoryMetaStore,
  mergeRatesSessions,
} from "../src/rc/learning-sync.ts";

const UID = "00000000-1111-4000-8000-000000000111";
const OTHER_UID = "00000000-2222-4000-8000-000000000222";
const OWNER = `account:${UID}`;
const TRACK = "rates-hour-v1";
const T0 = Date.parse("2027-01-02T18:29:00Z"); // 2027-01-02 23:59 IST
const T1 = Date.parse("2027-01-02T18:31:00Z"); // 2027-01-03 00:01 IST

const mustOk = (res) => {
  assert.equal(res.ok, true, JSON.stringify(res));
  return res.session;
};

function makeFixture(name, owner = OWNER) {
  const prior =
    name === "mask1"
      ? ["SYNTH-RATE-REV-1"]
      : name === "mask62"
        ? [
            "SYNTH-RATE-REV-2",
            "SYNTH-RATE-REV-3",
            "SYNTH-RATE-REV-4",
            "SYNTH-RATE-REV-5",
            "SYNTH-RATE-REV-6",
          ]
        : [];
  let s = mustOk(
    createRatesSession({
      owner,
      atMs: T0,
      sessionId: `chrono-${name}-0001`,
      priorExposure: { status: "known", itemIds: prior },
    }),
  );
  s = mustOk(advanceRatesSession(s, { type: "declare_guess", value: "unsure", atMs: T0 }));
  s = mustOk(advanceRatesSession(s, { type: "submit_answer", value: "40", atMs: T0 }));
  s = mustOk(advanceRatesSession(s, { type: "continue", atMs: T0 }));
  if (name === "tank") return { s, answer: 27 };
  s = mustOk(advanceRatesSession(s, { type: "submit_answer", value: "27", atMs: T0 }));
  s = mustOk(advanceRatesSession(s, { type: "continue", atMs: T0 }));
  s = mustOk(advanceRatesSession(s, { type: "start_review", atMs: T1 }));
  const answer = name === "mask1" ? 28 : 36;
  return { s, answer };
}

async function makeSqlHarness() {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid primary key);
    GRANT USAGE ON SCHEMA auth TO authenticated;
    CREATE FUNCTION auth.uid() returns uuid language sql stable AS $$
      SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    INSERT INTO auth.users VALUES ('${UID}'), ('${OTHER_UID}');
  `);
  for (const file of [
    "supabase/migrations/20261229171016_reader.sql",
    "supabase/staging/rc1.sql",
    "supabase/staging/rc1_exact.sql",
    "supabase/staging/rc2_recovery.sql",
    "supabase/staging/rc4_learning_sync.sql",
  ]) {
    await db.exec(readFileSync(file, "utf8"));
  }
  const asUser = (id) =>
    db.exec(`reset role; set role authenticated; set request.jwt.claim.sub='${id}';`);
  await asUser(UID);
  const transportFor = (id) => ({
    read: async () => {
      await asUser(id);
      return (
        await db.query("select public.witlap_learning_sync('read','rates-hour-v1',null,null) res")
      ).rows[0].res;
    },
    save: async (_t, doc, v, k) => {
      await asUser(id);
      return (
        await db.query(
          "select public.witlap_learning_sync('save','rates-hour-v1',$1::uuid,$2::jsonb,$3::uuid) res",
          [v, JSON.stringify(doc), k],
        )
      ).rows[0].res;
    },
    flagConflict: async (_t, v, payload, k) => {
      await asUser(id);
      return (
        await db.query(
          "select public.witlap_learning_sync('flag_conflict','rates-hour-v1',$1::uuid,$2::jsonb,$3::uuid) res",
          [v, JSON.stringify(payload), k],
        )
      ).rows[0].res;
    },
    resolveConflict: async (_t, v, payload, k) => {
      await asUser(id);
      return (
        await db.query(
          "select public.witlap_learning_sync('resolve_conflict','rates-hour-v1',$1::uuid,$2::jsonb,$3::uuid) res",
          [v, JSON.stringify(payload), k],
        )
      ).rows[0].res;
    },
  });
  return { db, asUser, transportFor };
}

test("LI-01: all 28 chronology paths reject split reveals symmetrically, preserve both copies, withhold disputed credit on third reader, and preserve valid transitions", async () => {
  const { db, transportFor } = await makeSqlHarness();
  try {
    const transport = transportFor(UID);
    const client = () =>
      createLearningSyncAdapter({
        owner: OWNER,
        metaStore: createMemoryMetaStore(),
        transport,
      });
    const out = [];
    for (const fixture of ["tank", "mask0", "mask1", "mask62"]) {
      const { s: x, answer } = makeFixture(fixture);
      const slot = (st) => st.reviews.at(-1) ?? st.application;
      const choose = (st, type, sec, n = answer) =>
        mustOk(
          advanceRatesSession(st, {
            type,
            atMs: x.lastAtMs + sec * 1000,
            ...(type === "submit_answer" ? { value: String(n) } : {}),
          }),
        );
      const correct = choose(x, "submit_answer", 30);
      const miss = choose(x, "submit_answer", 30, answer + 1);
      const reveal = choose(x, "reveal", 1);
      const helped = choose(reveal, "submit_answer", 30);
      const later = choose(correct, "reveal", 40);
      const laterMiss = choose(miss, "reveal", 40);
      const hint = choose(x, "hint", 1);

      const mRevAns = mergeRatesSessions(reveal, correct);
      const mAnsRev = mergeRatesSessions(correct, reveal);
      assert.equal(mRevAns.ok, false, `${fixture}: reveal vs answer must conflict`);
      assert.equal(mAnsRev.ok, false, `${fixture}: answer vs reveal must conflict`);
      assert.equal(mRevAns.code, "conflict");
      assert.equal(mAnsRev.code, "conflict");
      assert.equal(mRevAns.conflictKind, "split_reveal");
      assert.equal(mAnsRev.conflictKind, "split_reveal");

      const paths = [
        ["split • reveal saved first", x, reveal, correct, "withhold"],
        ["split • answer saved first", x, correct, reveal, "withhold"],
        ["shared reveal, then answer", reveal, reveal, helped, "assisted"],
        ["shared correct, then reveal", correct, correct, later, "independent"],
        ["shared miss, then reveal", miss, miss, laterMiss, "miss"],
        ["identical answer replay", x, correct, correct, "independent"],
        ["split hint vs answer", x, hint, correct, "withhold"],
      ];

      for (const [pathName, common, first, other, expected] of paths) {
        await db.exec("begin");
        try {
          const left = client();
          const right = client();
          assert.equal((await left.save(TRACK, common)).ok, true);
          assert.deepEqual((await right.restore(TRACK, null)).state, common);
          if (first !== common) assert.equal((await left.save(TRACK, first)).ok, true);

          const dec = await right.restore(TRACK, other);
          let stored = false;
          if (dec.ok && (dec.action === "upload" || dec.action === "combined")) {
            const w = await right.save(TRACK, dec.state, { expectedVersion: dec.version });
            assert.equal(w.ok, true, JSON.stringify(w));
            stored = true;
          }

          // Fresh third-reader reload from Postgres
          const third = client();
          const readback = await third.restore(TRACK, null);
          assert.equal(readback.ok, true);
          const result = readback.state;
          const sl = slot(result);

          if (expected === "withhold") {
            assert.equal(dec.ok, false, `${fixture} / ${pathName} must conflict`);
            assert.equal(dec.code, "conflict");
            assert.deepEqual(dec.local, other, `${fixture} / ${pathName} preserves local`);
            assert.deepEqual(dec.remote, first, `${fixture} / ${pathName} preserves remote`);
            assert.deepEqual(result, first, `${fixture} / ${pathName} preserves remote state untouched`);
            assert.equal(readback.dispute?.status, "unresolved", `${fixture} / ${pathName} third reader must see unresolved dispute`);
            // Server refuses advancing past unresolved conflict
            const blockedSave = await third.save(TRACK, later, { expectedVersion: readback.version });
            assert.equal(blockedSave.ok, false);
            assert.equal(blockedSave.code, "conflict");
            // Withheld evidence, view, streak, scheduling & export payload
            const ev = deriveRatesEvidence(result, result.lastAtMs, { dispute: readback.dispute });
            const view = deriveRatesView(result, result.lastAtMs, { dispute: readback.dispute });
            assert.equal(ev.status, "unresolved_conflict");
            assert.equal(ev.disputed, true);
            assert.equal(view.reviewAvailability, "unresolved_conflict");
            assert.equal(view.canStartReview, false);
            assert.equal(view.canStartPracticeReview, false);
            if (fixture === "tank") {
              assert.equal(ev.application.independentEligible, false);
              assert.equal(ev.application.independentSuccess, false);
              assert.equal(ev.totals.independentSuccesses, 0);
            } else {
              assert.equal(ev.recall.independentSuccesses, 0);
              assert.equal(ev.recall.streak, 0);
              assert.ok((ev.recall.nextDueDay ?? 0) <= result.lastDay + 1);
            }
            out.push({
              fixture,
              path: pathName,
              expected,
              action: dec.code,
              stored,
              dispute: readback.dispute.status,
              withheldStreak: ev.recall.streak,
              withheldIndSuccesses: fixture === "tank" ? ev.totals.independentSuccesses : ev.recall.independentSuccesses,
              withheldDaysToNext: ev.recall.nextDueDay === null ? null : ev.recall.nextDueDay - result.lastDay,
              verdict: "PASS",
            });
          } else {
            assert.equal(dec.ok, true, `${fixture} / ${pathName} should merge cleanly`);
            assert.equal(readback.dispute ?? null, null);
            assert.deepEqual(sl.firstAttempt, slot(other).firstAttempt);
            assert.equal(sl.revealed, slot(other).revealed);
            const a = sl.firstAttempt;
            const ev = deriveRatesEvidence(result, result.lastAtMs);
            if (expected === "assisted") {
              assert.equal(a.assisted, true);
              assert.equal(a.independentEligible, false);
              assert.equal(a.independentSuccess, false);
            } else if (expected === "miss") {
              assert.equal(a.correct, false);
              assert.equal(a.independentEligible, true);
              assert.equal(a.independentSuccess, false);
            } else {
              assert.equal(a.independentEligible, true);
              assert.equal(a.independentSuccess, true);
              assert.equal(a.assisted, false);
            }
            out.push({
              fixture,
              path: pathName,
              expected,
              action: dec.action,
              stored,
              dispute: "none",
              streak: ev.recall.streak,
              verdict: "PASS",
            });
          }
        } finally {
          await db.exec("rollback");
        }
      }
    }
    assert.equal(out.length, 28);
    assert.equal(out.filter((x) => x.path.startsWith("split •")).length, 8);
    assert.equal(out.filter((x) => !x.path.startsWith("split •")).length, 20);
    assert.equal(out.filter((x) => x.verdict === "PASS").length, 28);
    if (process.env.CHRONO_OUT) {
      writeFileSync(process.env.CHRONO_OUT, JSON.stringify(out, null, 2) + "\n");
    }
  } finally {
    await db.close();
  }
});

test("LI-01 DB & RatesStore: unanswered revealed or hinted slots cannot acquire clean answers across coach, application and review", async () => {
  const { db, asUser, transportFor } = await makeSqlHarness();
  try {
    for (const stageKind of ["coach", "application", "review"]) {
      let base = mustOk(createRatesSession({ owner: "guest", atMs: T0, sessionId: `store-guard-${stageKind}` }));
      base = mustOk(advanceRatesSession(base, { type: "declare_guess", value: "unsure", atMs: T0 }));
      if (stageKind !== "coach") {
        base = mustOk(advanceRatesSession(base, { type: "submit_answer", value: "40", atMs: T0 }));
        base = mustOk(advanceRatesSession(base, { type: "continue", atMs: T0 }));
      }
      if (stageKind === "review") {
        base = mustOk(advanceRatesSession(base, { type: "submit_answer", value: "27", atMs: T0 }));
        base = mustOk(advanceRatesSession(base, { type: "continue", atMs: T0 }));
        base = mustOk(advanceRatesSession(base, { type: "start_review", atMs: T1 }));
      }
      const revealed = mustOk(advanceRatesSession(base, { type: "reveal", atMs: base.lastAtMs + 1000 }));
      const cleanAns = mustOk(
        advanceRatesSession(base, {
          type: "submit_answer",
          value: stageKind === "coach" ? "40" : stageKind === "application" ? "27" : "36",
          atMs: base.lastAtMs + 30000,
        }),
      );
      const forged = structuredClone(cleanAns);
      const sl = stageKind === "coach" ? forged.coach : stageKind === "application" ? forged.application : forged.reviews[0];
      sl.revealed = true;
      forged.seq = revealed.seq + 1;

      const store = new RatesStore();
      await store.open(undefined, "guest");
      await store.save(revealed);
      await assert.rejects(() => store.save(forged), /history_conflict/);
      assert.equal(store.conflictCopies()?.conflictKind, "split_reveal");

      // Also verify unanswered hinted slot cannot acquire fewer-hint answer
      const hinted = mustOk(advanceRatesSession(base, { type: "hint", atMs: base.lastAtMs + 1000 }));
      const forgedHint = structuredClone(cleanAns);
      forgedHint.seq = hinted.seq + 1;
      const hintStore = new RatesStore();
      await hintStore.open(undefined, "guest");
      await hintStore.save(hinted);
      await assert.rejects(() => hintStore.save(forgedHint), /history_conflict/);

      // Same direct forged writes rejected by Postgres learning_guard
      const ownerRev = structuredClone(revealed);
      ownerRev.source.owner = OWNER;
      const ownerForged = structuredClone(forged);
      ownerForged.source.owner = OWNER;
      const ownerHint = structuredClone(hinted);
      ownerHint.source.owner = OWNER;
      const ownerForgedHint = structuredClone(forgedHint);
      ownerForgedHint.source.owner = OWNER;
      await db.exec("begin");
      try {
        const t = transportFor(UID);
        const s1 = await t.save(TRACK, ownerRev, null, "40000000-0000-4000-8000-000000000001");
        await assert.rejects(
          () => t.save(TRACK, ownerForged, s1.version, "40000000-0000-4000-8000-000000000002"),
          /reveal before answer conflict/,
        );
      } finally {
        await db.exec("rollback");
      }
      await db.exec("begin");
      try {
        const t = transportFor(UID);
        const s1 = await t.save(TRACK, ownerHint, null, "40000000-0000-4000-8000-000000000005");
        await assert.rejects(
          () => t.save(TRACK, ownerForgedHint, s1.version, "40000000-0000-4000-8000-000000000006"),
          /hint (regression|before answer conflict)|invalid rates learning state/,
        );
      } finally {
        await db.exec("rollback");
      }
      // Also test forged hint where slot.hintsUsed stays 1 while firstAttempt.hintsUsed drops to 0
      const forgedHintMismatch = structuredClone(ownerForgedHint);
      const fmSl = stageKind === "coach" ? forgedHintMismatch.coach : stageKind === "application" ? forgedHintMismatch.application : forgedHintMismatch.reviews[0];
      fmSl.hintsUsed = 1;
      await db.exec("begin");
      try {
        const t = transportFor(UID);
        const s1 = await t.save(TRACK, ownerHint, null, "40000000-0000-4000-8000-000000000007");
        await assert.rejects(
          () => t.save(TRACK, forgedHintMismatch, s1.version, "40000000-0000-4000-8000-000000000008"),
          /hint before answer conflict|invalid rates learning state/,
        );
      } finally {
        await db.exec("rollback");
      }

      // Cross-owner isolation: OTHER_UID cannot flag UID's row
      await db.exec("begin");
      try {
        const tA = transportFor(UID);
        const tB = transportFor(OTHER_UID);
        const s1 = await tA.save(TRACK, ownerRev, null, "40000000-0000-4000-8000-000000000003");
        await asUser(OTHER_UID);
        await assert.rejects(
          () =>
            tB.flagConflict(
              TRACK,
              s1.version,
              { kind: "split_reveal", slots: [stageKind], itemIds: [sl.itemId], local: ownerRev, remote: ownerRev },
              "40000000-0000-4000-8000-000000000004",
            ),
          /conflict|invalid/,
        );
      } finally {
        await db.exec("rollback");
      }
    }
  } finally {
    await db.close();
  }
});

test("Chronology classification, RatesStore quarantine offline reload, restore conflict preservation, and resolve_conflict audit", async () => {
  const { db, transportFor } = await makeSqlHarness();
  try {
    // 1) Distinguish historical_ambiguous from known chronology and disputed_unresolved
    const { s: appReady } = makeFixture("tank", "guest");
    const unrev = structuredClone(appReady.application);
    assert.equal(classifyRevealChronology(unrev), "known_unrevealed");
    const revFirst = mustOk(advanceRatesSession(appReady, { type: "reveal", atMs: T0 + 1000 }));
    assert.equal(classifyRevealChronology(revFirst.application), "known_reveal_first");
    const revAns = mustOk(advanceRatesSession(revFirst, { type: "submit_answer", value: "27", atMs: T0 + 2000 }));
    assert.equal(classifyRevealChronology(revAns.application), "known_reveal_first");
    const ansClean = mustOk(advanceRatesSession(appReady, { type: "submit_answer", value: "27", atMs: T0 + 2000 }));
    assert.equal(classifyRevealChronology(ansClean.application), "known_answer_first");
    const ansThenRev = mustOk(advanceRatesSession(ansClean, { type: "reveal", atMs: T0 + 3000 }));
    assert.equal(classifyRevealChronology(ansThenRev.application), "historical_ambiguous");
    assert.equal(classifyRevealChronology(ansClean.application, { disputed: true }), "disputed_unresolved");

    // 2) RatesStore.quarantine blocks further saves, preserves session bytes, and survives fake IndexedDB reload
    const backing = new Map();
    const fakeDb = {
      transaction: () => {
        const tx = {
          error: null,
          oncomplete: null,
          onerror: null,
          onabort: null,
          abort: () => queueMicrotask(() => tx.onabort?.()),
          objectStore: () => ({
            get: (k) => {
              const req = { result: backing.has(k) ? structuredClone(backing.get(k)) : undefined, error: null, onsuccess: null, onerror: null };
              queueMicrotask(() => req.onsuccess?.());
              return req;
            },
            put: (v, k) => {
              backing.set(k, structuredClone(v));
              const req = { result: k, error: null, onsuccess: null, onerror: null };
              queueMicrotask(() => {
                req.onsuccess?.();
                tx.oncomplete?.();
              });
              return req;
            },
          }),
        };
        return tx;
      },
    };
    const stale = new RatesStore(); await stale.open(fakeDb,"guest");
    const store1 = new RatesStore();
    await store1.open(fakeDb, "guest");
    await store1.save(ansClean);
    const sessionBefore = JSON.stringify(store1.session);
    const dispute = { status: "unresolved", slots: ["application"], itemIds: [ansClean.application.itemId], kinds: ["split_reveal"] };
    await store1.quarantine(dispute);
    assert.equal(JSON.stringify(store1.session), sessionBefore);
    await assert.rejects(() => store1.save(ansThenRev), /history_conflict|unresolved/);

    const store2 = new RatesStore();
    await store2.open(fakeDb, "guest");
    assert.deepEqual(store2.dispute, dispute);
    assert.equal(JSON.stringify(store2.session), sessionBefore);
    await assert.rejects(() => store2.save(ansThenRev), /history_conflict|unresolved/);

    await assert.rejects(() => stale.quarantine(dispute), /Stale/);
    const fresh = new RatesStore();
    await fresh.open(fakeDb,"guest");
    assert.deepEqual(fresh.session, ansClean);
    assert.deepEqual(fresh.dispute, dispute);
    assert.equal(fresh.revision, store1.revision);
    // 3) Server-side conflict flag + restore with differing local copy + resolve_conflict modes
    const { s: ownerReady } = makeFixture("mask0", OWNER);
    const rev = mustOk(advanceRatesSession(ownerReady, { type: "reveal", atMs: T1 + 1000 }));
    const ans = mustOk(advanceRatesSession(ownerReady, { type: "submit_answer", value: "36", atMs: T1 + 2000 }));
    const later = mustOk(advanceRatesSession(ans, { type: "reveal", atMs: T1 + 3000 }));

    await db.exec("begin");
    try {
      const transport = transportFor(UID);
      const a = createLearningSyncAdapter({ owner: OWNER, transport, metaStore: createMemoryMetaStore() });
      const b = createLearningSyncAdapter({ owner: OWNER, transport, metaStore: createMemoryMetaStore() });
      assert.equal((await a.save(TRACK, ownerReady)).ok, true);
      assert.equal((await b.restore(TRACK, null)).ok, true);
      assert.equal((await a.save(TRACK, ans)).ok, true);
      const conflictRes = await b.restore(TRACK, rev);
      assert.equal(conflictRes.ok, false);
      assert.equal(conflictRes.code, "conflict");
      assert.equal(conflictRes.status, "unresolved");
      assert.equal(conflictRes.serverFlagged, true);

      // Fourth device with local divergent copy does NOT silently lose its local copy
      const d = createLearningSyncAdapter({ owner: OWNER, transport, metaStore: createMemoryMetaStore() });
      const divergentRead = await d.restore(TRACK, later);
      assert.equal(divergentRead.ok, false);
      assert.equal(divergentRead.code, "conflict");
      assert.equal(divergentRead.status, "unresolved");
      assert.deepEqual(divergentRead.local, later);
      assert.deepEqual(divergentRead.remote, ans);

      // keep_quarantined and acknowledge_assisted keep credit withheld (audit append-only)
      const qRes = await d.resolveConflict(TRACK, "keep_quarantined");
      assert.equal(qRes.ok, true);
      assert.equal(qRes.envelope.dispute?.status, "unresolved");
      const ackRes = await d.resolveConflict(TRACK, "acknowledge_assisted");
      assert.equal(ackRes.ok, true);
      assert.equal(ackRes.envelope.dispute?.status, "unresolved");
      assert.equal(ackRes.envelope.dispute.records.length, 3);

      // Account assertions cannot override disputed chronology.
      assert.equal((await d.resolveConflict(TRACK, "confirm_answer_first")).ok, false);
      const reread = await transport.read(TRACK);
      assert.equal(reread.dispute.status, "unresolved");
      assert.equal(deriveRatesEvidence(reread.state, reread.state.lastAtMs, {dispute:reread.dispute}).recall.independentSuccesses, 0);
    } finally {
      await db.exec("rollback");
    }

    // 4) Idempotent retry of save right before flag_conflict returns dispute; confirm_answer_first replay safe
    await db.exec("begin");
    try {
      const transport = transportFor(UID);
      const reqSave = "40000000-0000-4000-8000-000000000091";
      const reqFlag = "40000000-0000-4000-8000-000000000092";
      const reqRes = "40000000-0000-4000-8000-000000000093";
      const s1 = await transport.save(TRACK, ans, null, reqSave);
      await transport.flagConflict(
        TRACK,
        s1.version,
        { kind: "split_reveal", slots: [`review:${ans.reviews[0].itemId}`], itemIds: [ans.reviews[0].itemId], local: rev, remote: ans },
        reqFlag,
      );
      const readAfterFlag = await transport.read(TRACK);
      assert.equal(readAfterFlag.dispute?.status, "unresolved");
      // Direct save with new requestId refused while unresolved (savepoint so tx stays usable)
      await db.exec("savepoint sp_blocked");
      await assert.rejects(
        () => transport.save(TRACK, later, readAfterFlag.version, "40000000-0000-4000-8000-000000000094"),
        /unresolved learning conflict/,
      );
      await db.exec("rollback to savepoint sp_blocked");
      // Idempotent resolve_conflict retry returns same result without duplicating audit entry
      const r1 = await transport.resolveConflict(TRACK, readAfterFlag.version, { resolution: "keep_quarantined" }, reqRes);
      const r2 = await transport.resolveConflict(TRACK, readAfterFlag.version, { resolution: "keep_quarantined" }, reqRes);
      assert.equal(r1.version, r2.version);
      assert.equal(r1.dispute.status, "unresolved");
      assert.equal(r2.dispute.records.length, r1.dispute.records.length);
    } finally {
      await db.exec("rollback");
    }
  } finally {
    await db.close();
  }
});

test("UI-02/03/04 view contract: 64 masks x 3 states (192 cases), mask 63, unknown before/due/exhausted, and 6 practices", () => {
  const answers = Object.fromEntries(
    SYNTHETIC_REVIEW_PROBLEMS.map((p) => [p.id, String((p.quantity * 60) / p.minutes)]),
  );
  let totalCases = 0;
  for (let mask = 0; mask < 64; mask++) {
    const priorIds = SYNTHETIC_REVIEW_PROBLEMS.filter((_, idx) => (mask & (1 << idx)) !== 0).map((p) => p.id);
    let base = mustOk(createRatesSession({ owner: "guest", atMs: T0, sessionId: `rep-${mask}-0001`, priorExposure: { status: "known", itemIds: priorIds } }));
    base = mustOk(advanceRatesSession(base, { type: "declare_guess", value: "unsure", atMs: T0 }));
    base = mustOk(advanceRatesSession(base, { type: "submit_answer", value: "40", atMs: T0 }));
    base = mustOk(advanceRatesSession(base, { type: "continue", atMs: T0 }));
    base = mustOk(advanceRatesSession(base, { type: "submit_answer", value: "27", atMs: T0 }));
    base = mustOk(advanceRatesSession(base, { type: "continue", atMs: T0 }));

    // Case 1: before due day
    const vBefore = deriveRatesView(base, T0);
    assert.equal(vBefore.canStartReview, false);
    assert.equal(vBefore.canStartPracticeReview, false);
    assert.equal(vBefore.availableActions.includes("start_review"), false);
    assert.equal(vBefore.availableActions.includes("start_practice_review"), false);
    totalCases++;

    // Case 2: on due day
    const vDue = deriveRatesView(base, T1);
    const expectedFresh = 6 - priorIds.length;
    assert.equal(vDue.freshReviewsRemaining, expectedFresh);
    if (expectedFresh > 0) {
      assert.equal(vDue.reviewAvailability, "fresh_available");
      assert.equal(vDue.canStartReview, true);
      assert.equal(vDue.availableActions.includes("start_review"), true);
      const started = mustOk(advanceRatesSession(base, { type: "start_review", atMs: T1 }));
      const vs = deriveRatesView(started, T1);
      assert.equal(vs.activeExposure, "fresh");
      assert.equal(vs.activeReviewKind, "fresh");
      const fb = mustOk(advanceRatesSession(started, { type: "submit_answer", value: answers[vs.problem.id], atMs: T1 + 1000 }));
      assert.equal(deriveRatesView(fb, T1 + 1000).activeReviewKind, "fresh");
    } else {
      // mask === 63: exhausted
      assert.equal(vDue.reviewAvailability, "exhausted");
      assert.equal(vDue.canStartReview, false);
      assert.equal(vDue.canStartPracticeReview, true);
      assert.equal(vDue.availableActions.includes("start_review"), false);
      assert.equal(vDue.availableActions.includes("start_practice_review"), true);
      const started = mustOk(advanceRatesSession(base, { type: "start_practice_review", atMs: T1 }));
      const vs = deriveRatesView(started, T1);
      assert.equal(vs.activeExposure, "repeat");
      assert.equal(vs.activeReviewKind, "repeat");
      assert.doesNotMatch(vs.accessibleLabel, /fresh|new|delayed review/i);
      const fb = mustOk(advanceRatesSession(started, { type: "submit_answer", value: answers[vs.problem.id], atMs: T1 + 1000 }));
      const vfb = deriveRatesView(fb, T1 + 1000);
      assert.equal(vfb.activeReviewKind, "repeat");
      assert.equal(vfb.firstAttempt.independentEligible, false);
      assert.equal(vfb.firstAttempt.exposureStatus, "repeat");
    }
    totalCases++;

    // Case 3: paused at summary — never advertises start_review / start_practice_review
    const paused = mustOk(advanceRatesSession(base, { type: "pause", atMs: T1 }));
    const vPaused = deriveRatesView(paused, T1);
    assert.equal(vPaused.reviewAvailability, "paused");
    assert.equal(vPaused.canStartReview, false);
    assert.equal(vPaused.canStartPracticeReview, false);
    assert.deepEqual(vPaused.availableActions, ["resume"]);
    totalCases++;
  }
  assert.equal(totalCases, 192);

  // Unknown exposure: before due, due, and all 6 practice reviews exhausted
  let unk = mustOk(createRatesSession({ owner: "guest", atMs: T0, sessionId: "unk-all-0001", priorExposure: { status: "unknown" } }));
  unk = mustOk(advanceRatesSession(unk, { type: "declare_guess", value: "unsure", atMs: T0 }));
  unk = mustOk(advanceRatesSession(unk, { type: "submit_answer", value: "40", atMs: T0 }));
  unk = mustOk(advanceRatesSession(unk, { type: "continue", atMs: T0 }));
  const vUnkTank = deriveRatesView(unk, T0);
  assert.equal(vUnkTank.activeExposure, "unknown");
  assert.equal(vUnkTank.activeReviewKind, null);
  unk = mustOk(advanceRatesSession(unk, { type: "submit_answer", value: "27", atMs: T0 }));
  unk = mustOk(advanceRatesSession(unk, { type: "continue", atMs: T0 }));
  const vUnkBefore = deriveRatesView(unk, T0);
  assert.equal(vUnkBefore.reviewAvailability, "unknown_exposure");
  assert.equal(vUnkBefore.canStartReview, false);
  assert.equal(vUnkBefore.canStartPracticeReview, false);
  assert.equal(vUnkBefore.availableActions.includes("start_practice_review"), false);
  assert.equal(deriveRatesView(unk, T1).canStartPracticeReview, true);

  let dayMs = T1;
  for (let i = 0; i < 6; i++) {
    const vReady = deriveRatesView(unk, dayMs);
    assert.equal(vReady.reviewAvailability, "unknown_exposure");
    assert.equal(vReady.canStartReview, false);
    assert.equal(vReady.canStartPracticeReview, true);
    unk = mustOk(advanceRatesSession(unk, { type: "start_practice_review", atMs: dayMs }));
    const vr = deriveRatesView(unk, dayMs);
    assert.equal(vr.activeExposure, "unknown");
    assert.equal(vr.activeReviewKind, "unknown");
    unk = mustOk(advanceRatesSession(unk, { type: "submit_answer", value: answers[vr.problem.id], atMs: dayMs + 1000 }));
    const vf = deriveRatesView(unk, dayMs + 1000);
    assert.equal(vf.activeReviewKind, "unknown");
    assert.equal(vf.firstAttempt.independentEligible, false);
    unk = mustOk(advanceRatesSession(unk, { type: "continue", atMs: dayMs + 2000 }));
    dayMs += 86400000;
  }
  const vUnkDone = deriveRatesView(unk, dayMs);
  assert.equal(vUnkDone.canStartReview, false);
  assert.equal(vUnkDone.canStartPracticeReview, false);
  assert.equal(vUnkDone.availableActions.includes("start_practice_review"), false);
  assert.equal(vUnkDone.evidence.recall.unknownExposureAttempts, 6);
  assert.equal(vUnkDone.evidence.recall.independentAttempts, 0);
  assert.equal(resumeRatesSession(unk).ok, true);
});

test("RC4.3 selection transitions (384/384): 64 masks x 6 ordered variants + hint/reveal/retry/repeatApp states", () => {
  const answers = Object.fromEntries(
    SYNTHETIC_REVIEW_PROBLEMS.map((p) => [p.id, String((p.quantity * 60) / p.minutes)]),
  );
  let transitions = 0;
  for (let mask = 0; mask < 64; mask++) {
    const prior = SYNTHETIC_REVIEW_PROBLEMS.filter((_, i) => (mask & (1 << i)) !== 0).map((p) => p.id);
    const seen = new Set(prior);
    let s = mustOk(createRatesSession({ owner: "guest", atMs: T0, sessionId: `ord-${mask}-0001`, priorExposure: { status: "known", itemIds: prior } }));
    s = mustOk(advanceRatesSession(s, { type: "declare_guess", value: "unsure", atMs: T0 }));
    s = mustOk(advanceRatesSession(s, { type: "submit_answer", value: "40", atMs: T0 }));
    s = mustOk(advanceRatesSession(s, { type: "continue", atMs: T0 }));
    s = mustOk(advanceRatesSession(s, { type: "submit_answer", value: "27", atMs: T0 }));
    s = mustOk(advanceRatesSession(s, { type: "continue", atMs: T0 }));
    let dayMs = T1;
    for (let step = 0; step < 6; step++) {
      const expectedUnseen = SYNTHETIC_REVIEW_PROBLEMS.filter((p) => !seen.has(p.id));
      const vSum = deriveRatesView(s, dayMs);
      assert.equal(vSum.freshReviewsRemaining, expectedUnseen.length);
      if (expectedUnseen.length > 0) {
        assert.equal(vSum.canStartReview, true);
        assert.equal(vSum.canStartPracticeReview, false);
        s = mustOk(advanceRatesSession(s, { type: "start_review", atMs: dayMs }));
        const vr = deriveRatesView(s, dayMs);
        assert.equal(vr.problem.id, expectedUnseen[0].id);
        assert.equal(vr.activeReviewKind, "fresh");
        seen.add(vr.problem.id);
        s = mustOk(advanceRatesSession(s, { type: "submit_answer", value: answers[vr.problem.id], atMs: dayMs + 100 }));
        assert.equal(deriveRatesView(s, dayMs + 100).activeReviewKind, "fresh");
        s = mustOk(advanceRatesSession(s, { type: "continue", atMs: dayMs + 200 }));
      } else {
        assert.equal(vSum.canStartReview, false);
        assert.equal(vSum.reviewAvailability, "exhausted");
        assert.equal(vSum.freshReviewsRemaining, 0);
        const usedIds = new Set(s.reviews.map((r) => r.itemId));
        if (usedIds.size < 6) {
          assert.equal(vSum.canStartPracticeReview, true);
          s = mustOk(advanceRatesSession(s, { type: "start_practice_review", atMs: dayMs }));
          const vr = deriveRatesView(s, dayMs);
          assert.equal(vr.activeReviewKind, "repeat");
          assert.equal(vr.activeExposure, "repeat");
          s = mustOk(advanceRatesSession(s, { type: "submit_answer", value: answers[vr.problem.id], atMs: dayMs + 100 }));
          const vf = deriveRatesView(s, dayMs + 100);
          assert.equal(vf.activeReviewKind, "repeat");
          assert.equal(vf.firstAttempt.independentEligible, false);
          s = mustOk(advanceRatesSession(s, { type: "continue", atMs: dayMs + 200 }));
        } else {
          assert.equal(vSum.canStartPracticeReview, false);
        }
      }
      dayMs += 20 * 86400000;
      transitions++;
    }
  }
  assert.equal(transitions, 384);

  // Repeated application stays marked repeat across active & summary views
  let ra = mustOk(createRatesSession({ owner: "guest", atMs: T0, sessionId: "repeat-app-0001", priorExposure: { status: "known", itemIds: ["SYNTH-RATE-APP-1", "SYNTH-RATE-COACH-1"] } }));
  ra = mustOk(advanceRatesSession(ra, { type: "declare_guess", value: "unsure", atMs: T0 }));
  ra = mustOk(advanceRatesSession(ra, { type: "submit_answer", value: "40", atMs: T0 }));
  ra = mustOk(advanceRatesSession(ra, { type: "continue", atMs: T0 }));
  assert.equal(deriveRatesView(ra, T0).activeExposure, "repeat");
  assert.doesNotMatch(deriveRatesView(ra, T0).accessibleLabel, /fresh/i);
  ra = mustOk(advanceRatesSession(ra, { type: "submit_answer", value: "27", atMs: T0 + 100 }));
  assert.equal(deriveRatesView(ra, T0 + 100).activeExposure, "repeat");
  assert.equal(deriveRatesView(ra, T0 + 100).firstAttempt.independentEligible, false);
  ra = mustOk(advanceRatesSession(ra, { type: "continue", atMs: T0 + 200 }));
  assert.equal(deriveRatesView(ra, T0 + 200).evidence.application.exposureStatus, "repeat");
  assert.equal(deriveRatesView(ra, T0 + 200).evidence.application.independentEligible, false);

  // mask63 & unknown practice keep activeReviewKind across hint, reveal, miss and retry
  for (const kind of ["repeat", "unknown"]) {
    const prior = kind === "repeat"
      ? { status: "known", itemIds: SYNTHETIC_REVIEW_PROBLEMS.map((p) => p.id) }
      : { status: "unknown", itemIds: ["SYNTH-RATE-REV-3"] };
    let b = mustOk(createRatesSession({ owner: "guest", atMs: T0, sessionId: `hr-${kind}-0001`, priorExposure: prior }));
    b = mustOk(advanceRatesSession(b, { type: "declare_guess", value: "unsure", atMs: T0 }));
    b = mustOk(advanceRatesSession(b, { type: "submit_answer", value: "40", atMs: T0 }));
    b = mustOk(advanceRatesSession(b, { type: "continue", atMs: T0 }));
    b = mustOk(advanceRatesSession(b, { type: "submit_answer", value: "27", atMs: T0 }));
    b = mustOk(advanceRatesSession(b, { type: "continue", atMs: T0 }));
    b = mustOk(advanceRatesSession(b, { type: "start_practice_review", atMs: T1 }));
    const hinted = mustOk(advanceRatesSession(b, { type: "hint", atMs: T1 + 100 }));
    assert.equal(deriveRatesView(hinted, T1 + 100).activeReviewKind, kind);
    const revealed = mustOk(advanceRatesSession(b, { type: "reveal", atMs: T1 + 100 }));
    assert.equal(deriveRatesView(revealed, T1 + 100).activeReviewKind, kind);
    const missed = mustOk(advanceRatesSession(b, { type: "submit_answer", value: "99", atMs: T1 + 100 }));
    assert.equal(deriveRatesView(missed, T1 + 100).activeReviewKind, kind);
    const retried = mustOk(advanceRatesSession(missed, { type: "retry", value: "36", atMs: T1 + 200 }));
    assert.equal(deriveRatesView(retried, T1 + 200).activeReviewKind, kind);
    assert.equal(deriveRatesView(retried, T1 + 200).firstAttempt.independentEligible, false);
  }
});
