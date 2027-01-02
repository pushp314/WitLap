// Local PGlite verification for supabase/staging/rc4_learning_sync.sql AND src/rc/learning-sync.ts together.
// Note: PGlite executes on a single embedded Postgres connection, so simultaneous first saves
// are simulated sequentially (both callers passing expected=null). True parallel TCP locking
// requires a multi-connection local Postgres instance.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import {
  advanceRatesSession,
  createRatesSession,
} from "../src/think/rates.ts";
import { emptyBook, record } from "../src/think/engine.ts";
import {
  attachThinkEventIds,
  createLearningSyncAdapter,
  createMemoryMetaStore,
  rebindGuestRatesSession,
} from "../src/rc/learning-sync.ts";

const db = new PGlite();
const userA = "30000000-0000-4000-8000-000000000001";
const userB = "30000000-0000-4000-8000-000000000002";
const req1 = "40000000-0000-4000-8000-000000000001";
const req2 = "40000000-0000-4000-8000-000000000002";
const req3 = "40000000-0000-4000-8000-000000000003";
const req4 = "40000000-0000-4000-8000-000000000004";
const req5 = "40000000-0000-4000-8000-000000000005";

const one = async (sql, params = []) => (await db.query(sql, params)).rows[0]?.v;
const asRole = (id) =>
  db.exec(`reset role; set role authenticated; set request.jwt.claim.sub = '${id}';`);
const sync = (op, track, expected = null, doc = null, reqId = null) =>
  one("select public.witlap_learning_sync($1, $2, $3, $4, $5) v", [
    op,
    track,
    expected,
    doc ? JSON.stringify(doc) : null,
    reqId,
  ]);
const makeTransport = (userId, hooks = {}) => ({
  async read(track) {
    await asRole(userId);
    return sync("read", track);
  },
  async save(track, doc, expectedVersion, requestId) {
    await asRole(userId);
    if (hooks.beforeSave) hooks.beforeSave({ track, doc, expectedVersion, requestId });
    const res = await sync("save", track, expectedVersion, doc, requestId);
    if (hooks.afterSave) hooks.afterSave({ track, doc, expectedVersion, requestId, res });
    return res;
  },
});
const ok = (res) => {
  assert.equal(res.ok, true, JSON.stringify(res));
  return res.session;
};
const reverseKeys = (v) =>
  Array.isArray(v)
    ? v.map(reverseKeys)
    : v && typeof v === "object"
      ? Object.fromEntries(Object.entries(v).reverse().map(([k, val]) => [k, reverseKeys(val)]))
      : v;

const T0 = Date.parse("2026-12-31T18:25:00Z"); // 2026-12-31 23:55 IST
const T1 = Date.parse("2026-12-31T18:30:00Z"); // 2027-01-01 00:00 IST

const rc1Sql =
  readFileSync("supabase/staging/rc1.sql", "utf8") +
  readFileSync("supabase/staging/rc1_exact.sql", "utf8") +
  readFileSync("supabase/staging/rc2_recovery.sql", "utf8");
const rc4Sql = readFileSync("supabase/staging/rc4_learning_sync.sql", "utf8");
const rollbackSql = `
  drop function if exists public.witlap_learning_sync(text, text, uuid, jsonb, uuid);
  drop table if exists witlap_private.learning_backups;
  drop function if exists witlap_private.learning_guard();
  drop function if exists witlap_private.learning_validate_think_state(jsonb);
  drop function if exists witlap_private.learning_validate_rates_state(uuid, jsonb);
  drop function if exists witlap_private.learning_validate_rates_slot(jsonb, text, boolean, text, bigint, bigint);
  drop function if exists witlap_private.learning_validate_rates_attempt(jsonb, text, boolean, text, jsonb);
  drop function if exists witlap_private.learning_rates_answer(text);
  drop function if exists witlap_private.learning_is_id_array(jsonb, int, text);
  drop function if exists witlap_private.learning_is_valid_date(text);
  drop function if exists witlap_private.learning_ist_day(bigint);
  drop function if exists witlap_private.learning_is_safe_ms(jsonb);
  drop function if exists witlap_private.learning_is_uint6(jsonb);
`;

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key);
    grant usage on schema auth to authenticated;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    insert into auth.users values ('${userA}'), ('${userB}');
  `);
  await db.exec(readFileSync("supabase/migrations/20261229171016_reader.sql", "utf8"));
  await db.exec(rc1Sql);

  // Verify transactional migration rollback leaves zero trace and rc1_backups intact
  await db.exec("begin;" + rc4Sql + "rollback;");
  assert.equal(await one("select to_regclass('witlap_private.learning_backups') is null v"), true);
  assert.equal(await one("select to_regclass('witlap_private.rc1_backups') is not null v"), true);

  // Apply migration cleanly
  await db.exec(rc4Sql);

  // Anonymous denied
  await db.exec("reset role; set role anon;");
  await assert.rejects(() => sync("read", "rates-hour-v1"), /permission denied/);
  await assert.rejects(() => sync("read", "think-v1"), /permission denied/);

  // Empty JWT claim denied
  await db.exec("reset role; set role authenticated; set request.jwt.claim.sub = '';");
  await assert.rejects(() => sync("read", "rates-hour-v1"), /sign-in required/);

  // Direct table writes MUST be denied for authenticated callers
  await asRole(userA);
  await assert.rejects(
    db.exec(
      `insert into witlap_private.learning_backups(owner, track_key, schema_version, state) values ('${userA}', 'rates-hour-v1', 1, '{}')`,
    ),
    /permission denied/,
  );
  await assert.rejects(db.exec("update witlap_private.learning_backups set state = '{}'"), /permission denied/);
  await assert.rejects(db.exec("delete from witlap_private.learning_backups"), /permission denied/);

  // Verify rc1_backups works before and after RC4 operations
  const rc1State = {
    schema: 1,
    revision: 0,
    history: [],
    active: null,
    focus: [],
    practice: {},
    memory: {},
    guided: false,
  };
  const rc1Res = await one("select public.witlap_rc1_sync('save', null, $1) v", [JSON.stringify(rc1State)]);
  assert.ok(rc1Res.version);

  // Guest session rejected until explicitly rebound; guest original remains untouched
  const guestSession = ok(createRatesSession({ owner: "guest", atMs: T0, sessionId: "rates-guest-0001" }));
  const guestBefore = JSON.stringify(guestSession);
  await assert.rejects(() => sync("save", "rates-hour-v1", null, guestSession, req1), /invalid rates learning state/);
  const copied = rebindGuestRatesSession(guestSession, `account:${userA}`);
  assert.equal(copied.ok, true);
  assert.equal(JSON.stringify(guestSession), guestBefore);
  assert.equal(copied.accountCopy.source.owner, `account:${userA}`);

  // Reject PII, forged coach credit, impossible calendar date, mismatched lap outcome
  await assert.rejects(
    () => sync("save", "rates-hour-v1", null, { ...copied.accountCopy, email: "a@example.invalid" }, req1),
    /invalid rates learning state/,
  );
  const badLapSource = {
    ...copied.accountCopy,
    source: {
      kind: "lap",
      owner: `account:${userA}`,
      synthetic: true,
      date: "2026-02-30",
      release: "a".repeat(64),
      itemId: "SIM-Q-AE",
      itemVersion: 1,
      method: "opAE",
      slot: 5,
      mappingId: "M1",
      reusesCoachItem: true,
      outcome: "unresolved_incorrect",
      first: "12",
      final: "12",
      key: "40",
      corrected: false,
      help: false,
      reread: false,
    },
  };
  await assert.rejects(() => sync("save", "rates-hour-v1", null, badLapSource, req1), /invalid rates learning state/);
  badLapSource.source.date = "2026-12-31";
  badLapSource.source.outcome = "corrected_after_first_miss";
  await assert.rejects(() => sync("save", "rates-hour-v1", null, badLapSource, req1), /invalid rates learning state/);

  // Two simulated devices for User A sharing real PGlite database via createLearningSyncAdapter
  const metaDev1 = createMemoryMetaStore();
  const metaDev2 = createMemoryMetaStore();
  let dropOnce = true;
  const dev1 = createLearningSyncAdapter({
    owner: `account:${userA}`,
    metaStore: metaDev1,
    transport: makeTransport(userA, {
      afterSave() {
        if (dropOnce) {
          dropOnce = false;
          throw Error("network reset after commit");
        }
      },
    }),
  });
  const dev2 = createLearningSyncAdapter({
    owner: `account:${userA}`,
    metaStore: metaDev2,
    transport: makeTransport(userA),
  });

  // 1) First save with lost response after DB commit -> retry recovers exact committed version idempotently
  const saved1 = await dev1.save("rates-hour-v1", copied.accountCopy);
  assert.equal(saved1.ok, true);
  assert.equal(saved1.attempts, 2);

  // 2) JSON key order cannot cause false idempotency conflict
  const keyReorderedRetry = await sync(
    "save",
    "rates-hour-v1",
    null,
    reverseKeys(copied.accountCopy),
    saved1.requestId,
  );
  assert.equal(keyReorderedRetry.version, saved1.envelope.version);

  // 3) Changed payload with same requestId fails closed
  const advanced1 = ok(advanceRatesSession(copied.accountCopy, { type: "declare_guess", value: "smaller", atMs: T0 + 10 }));
  await assert.rejects(
    () => sync("save", "rates-hour-v1", null, advanced1, saved1.requestId),
    /request id conflict/,
  );

  // 4) Simulated simultaneous first save from dev2 (expected=null) fails closed with conflict
  const simFirstRace = await dev2.save("rates-hour-v1", advanced1, { expectedVersion: null });
  assert.equal(simFirstRace.ok, false);
  assert.equal(simFirstRace.code, "conflict");

  // 5) User B cannot read or overwrite User A's rows
  const devB = createLearningSyncAdapter({
    owner: `account:${userB}`,
    transport: makeTransport(userB),
  });
  assert.equal((await devB.read("rates-hour-v1")).envelope, null);
  const crossSave = await devB.save("rates-hour-v1", advanced1, { expectedVersion: saved1.envelope.version });
  assert.equal(crossSave.ok, false);
  assert.equal(crossSave.code, "owner_mismatch");

  // 6) dev2 restores User A's state, advances to unfinished open review, saves
  const r2 = await dev2.restore("rates-hour-v1", null);
  assert.equal(r2.ok, true);
  assert.equal(r2.action, "download");
  let cur = r2.state;
  cur = ok(advanceRatesSession(cur, { type: "declare_guess", value: "smaller", atMs: T0 + 10 }));
  cur = ok(advanceRatesSession(cur, { type: "submit_answer", value: "40", atMs: T0 + 20 }));
  const forgedCoach = structuredClone(cur);
  forgedCoach.coach.firstAttempt.independentEligible = true;
  await assert.rejects(() => sync("save", "rates-hour-v1", r2.version, forgedCoach, req2), /invalid rates learning state/);
  cur = ok(advanceRatesSession(cur, { type: "continue", atMs: T0 + 30 }));
  cur = ok(advanceRatesSession(cur, { type: "submit_answer", value: "27", atMs: T0 + 40 }));
  cur = ok(advanceRatesSession(cur, { type: "continue", atMs: T0 + 50 }));
  cur = ok(advanceRatesSession(cur, { type: "start_review", atMs: T1 }));
  const savedOpen = await dev2.save("rates-hour-v1", cur);
  assert.equal(savedOpen.ok, true);

  // 7) Intervening write from dev2 blocks stale dev1 write with PT409 (preserving dev2's row)
  const staleWrite = await dev1.save("rates-hour-v1", advanced1);
  assert.equal(staleWrite.ok, false);
  assert.equal(staleWrite.code, "conflict");

  // 8) dev1 restores, legitimately completes unfinished review slot, saves
  const r1 = await dev1.restore("rates-hour-v1", null);
  assert.equal(r1.ok, true);
  const finishedRev = ok(advanceRatesSession(r1.state, { type: "submit_answer", value: "36", atMs: T1 + 10 }));
  const savedDone = await dev1.save("rates-hour-v1", finishedRev);
  assert.equal(savedDone.ok, true);
  assert.equal(savedDone.envelope.state.reviews[0].firstAttempt.submitted, "36");

  // 9) Attempting to rewrite completed review attempt or exposure history is rejected
  const rewriteRev = structuredClone(finishedRev);
  rewriteRev.reviews[0].firstAttempt.submitted = "12";
  rewriteRev.reviews[0].firstAttempt.correct = false;
  rewriteRev.reviews[0].firstAttempt.independentSuccess = false;
  rewriteRev.streak = 0;
  rewriteRev.dueDay = finishedRev.reviews[0].firstAttempt.day + 1;
  await asRole(userA);
  await assert.rejects(
    () => sync("save", "rates-hour-v1", savedDone.envelope.version, rewriteRev, req3),
    /review first attempt conflict/,
  );

  // 10) User B exposure shrink rejected, non-sequential fresh review accepted,
  //     duplicate/unknown review IDs and forged answer correctness rejected
  await asRole(userB);
  const bExp = ok(
    createRatesSession({
      owner: `account:${userB}`,
      atMs: T0,
      sessionId: "rates-userb-0001",
      priorExposure: { status: "known", itemIds: ["SYNTH-RATE-REV-1", "SYNTH-RATE-APP-1"] },
    }),
  );
  const sb1 = await sync("save", "rates-hour-v1", null, bExp, req1);
  const dropped = structuredClone(bExp);
  dropped.exposure.priorItemIds = [];
  await assert.rejects(() => sync("save", "rates-hour-v1", sb1.version, dropped, req2), /exposure history shrink/);

  let bRun = ok(advanceRatesSession(bExp, { type: "declare_guess", value: "unsure", atMs: T0 + 10 }));
  bRun = ok(advanceRatesSession(bRun, { type: "submit_answer", value: "40", atMs: T0 + 20 }));
  bRun = ok(advanceRatesSession(bRun, { type: "continue", atMs: T0 + 30 }));
  bRun = ok(advanceRatesSession(bRun, { type: "submit_answer", value: "27", atMs: T0 + 40 }));
  bRun = ok(advanceRatesSession(bRun, { type: "continue", atMs: T0 + 50 }));
  bRun = ok(advanceRatesSession(bRun, { type: "start_review", atMs: T1 }));
  assert.equal(bRun.reviews[0].itemId, "SYNTH-RATE-REV-2");

  // Forged wrong answer marked correct rejected at SQL layer
  const forgedKey = structuredClone(bRun);
  forgedKey.application.firstAttempt.submitted = "99";
  forgedKey.application.firstAttempt.correct = true;
  await assert.rejects(
    () => sync("save", "rates-hour-v1", sb1.version, forgedKey, req2),
    /invalid rates learning state/,
  );

  // Valid non-sequential open review (REV-2) saves and restores cleanly
  const sb2 = await sync("save", "rates-hour-v1", sb1.version, bRun, req2);
  assert.equal(sb2.state.reviews[0].itemId, "SYNTH-RATE-REV-2");

  // Complete REV-2 and advance to REV-3
  bRun = ok(advanceRatesSession(bRun, { type: "submit_answer", value: "28", atMs: T1 + 10 }));
  bRun = ok(advanceRatesSession(bRun, { type: "continue", atMs: T1 + 20 }));
  const t2 = (bRun.dueDay + 1) * 86400000;
  bRun = ok(advanceRatesSession(bRun, { type: "start_review", atMs: t2 }));
  assert.equal(bRun.reviews[1].itemId, "SYNTH-RATE-REV-3");
  const sb3 = await sync("save", "rates-hour-v1", sb2.version, bRun, req3);
  assert.deepEqual(
    sb3.state.reviews.map((r) => r.itemId),
    ["SYNTH-RATE-REV-2", "SYNTH-RATE-REV-3"],
  );

  // Duplicate review ID rejected by SQL
  const dupSql = structuredClone(bRun);
  dupSql.reviews[1].itemId = "SYNTH-RATE-REV-2";
  await assert.rejects(
    () => sync("save", "rates-hour-v1", sb3.version, dupSql, req4),
    /invalid rates learning state/,
  );

  // Unknown review ID rejected by SQL
  const unkSql = structuredClone(bRun);
  unkSql.reviews[1].itemId = "SYNTH-RATE-REV-99";
  await assert.rejects(
    () => sync("save", "rates-hour-v1", sb3.version, unkSql, req4),
    /invalid rates learning state/,
  );

  // Changing an existing slot's itemId in place is blocked by learning_guard (review identity conflict)
  const swapSlotSql = structuredClone(bRun);
  swapSlotSql.reviews[1].itemId = "SYNTH-RATE-REV-1";
  await assert.rejects(
    () => sync("save", "rates-hour-v1", sb3.version, swapSlotSql, req4),
    /review identity conflict/,
  );

  // Forged fresh exposure on previously exposed REV-1 appended as slot 2 rejected by SQL
  bRun = ok(advanceRatesSession(bRun, { type: "submit_answer", value: "36", atMs: t2 + 10 }));
  bRun = ok(advanceRatesSession(bRun, { type: "continue", atMs: t2 + 20 }));
  const t3 = (bRun.dueDay + 1) * 86400000;
  const fakeFreshSql = structuredClone(bRun);
  fakeFreshSql.reviews.push({
    itemId: "SYNTH-RATE-REV-1",
    openedDay: Math.floor((t3 + 19800000) / 86400000),
    openedAtMs: t3,
    hintsUsed: 0,
    revealed: false,
    firstAttempt: {
      itemId: "SYNTH-RATE-REV-1",
      itemVersion: 1,
      day: Math.floor((t3 + 19800000) / 86400000),
      atMs: t3 + 5,
      submitted: "36",
      correct: true,
      assisted: false,
      hintsUsed: 0,
      revealedBeforeAnswer: false,
      declaredGuess: false,
      repeatItem: false,
      exposureStatus: "fresh",
      independentEligible: true,
      independentSuccess: true,
    },
    retry: null,
  });
  fakeFreshSql.stage = "review_feedback";
  fakeFreshSql.resumeStage = "review_feedback";
  fakeFreshSql.lastAtMs = t3 + 5;
  fakeFreshSql.lastDay = Math.floor((t3 + 19800000) / 86400000);
  await assert.rejects(
    () => sync("save", "rates-hour-v1", sb3.version, fakeFreshSql, req4),
    /invalid rates learning state/,
  );

  // Repeat review slot (REV-1 in priorItemIds, marked repeat & non-independent) accepted by SQL
  const validRepeatSql = structuredClone(fakeFreshSql);
  validRepeatSql.reviews[2].firstAttempt.repeatItem = true;
  validRepeatSql.reviews[2].firstAttempt.exposureStatus = "repeat";
  validRepeatSql.reviews[2].firstAttempt.independentEligible = false;
  validRepeatSql.reviews[2].firstAttempt.independentSuccess = false;
  validRepeatSql.streak = 0;
  validRepeatSql.dueDay = validRepeatSql.reviews[2].firstAttempt.day + 1;
  const sb4 = await sync("save", "rates-hour-v1", sb3.version, validRepeatSql, req4);
  assert.equal(sb4.state.reviews[2].firstAttempt.exposureStatus, "repeat");
  assert.equal(sb4.state.reviews[2].firstAttempt.independentEligible, false);

  // Verify adapter round-trip restores non-sequential review history cleanly
  const devB2 = createLearningSyncAdapter({
    owner: `account:${userB}`,
    transport: makeTransport(userB),
  });
  const bRestored = await devB2.restore("rates-hour-v1", null);
  assert.equal(bRestored.ok, true);
  assert.deepEqual(
    bRestored.state.reviews.map((r) => r.itemId),
    ["SYNTH-RATE-REV-2", "SYNTH-RATE-REV-3", "SYNTH-RATE-REV-1"],
  );

  // 10b) Conflict quarantine & resolve_conflict audit on userA's rates-hour-v1 (third-reader check)
  await asRole(userA);
  const reqFlag = "40000000-0000-4000-8000-0000000000f1";
  const reqResolve = "40000000-0000-4000-8000-0000000000f2";
  const reqAfterFlag = "40000000-0000-4000-8000-0000000000f3";
  const curA = await sync("read", "rates-hour-v1");
  const curRev = curA.state;
  const revConflictLocal = structuredClone(curRev);
  const flagged = await sync(
    "flag_conflict",
    "rates-hour-v1",
    curA.version,
    {
      kind: "split_reveal",
      slots: ["application"],
      itemIds: [curRev.application.itemId],
      local: revConflictLocal,
      remote: curRev,
    },
    reqFlag,
  );
  assert.equal(flagged.dispute.status, "unresolved");
  const thirdRead = await sync("read", "rates-hour-v1");
  assert.equal(thirdRead.dispute.status, "unresolved");
  await assert.rejects(
    () => sync("save", "rates-hour-v1", thirdRead.version, curRev, reqAfterFlag),
    /unresolved learning conflict/,
  );
  const cleared = await sync(
    "resolve_conflict",
    "rates-hour-v1",
    thirdRead.version,
    { resolution: "confirm_answer_first" },
    reqResolve,
  );
  assert.equal(cleared.dispute ?? null, null);
  assert.equal((await sync("read", "rates-hour-v1")).dispute ?? null, null);

  // 11) think-v1: legacy book without eventIds saved, then upgraded to stable eventIds across two devices
  await asRole(userA);
  let legacyBook = record(emptyBook(), "times25", [20818, "begin"]);
  legacyBook = record(legacyBook, "times25", [20818, "answer", 1200, 3]);
  // Invalid think day > 100000 rejected
  await assert.rejects(
    () => sync("save", "think-v1", null, { version: 1, tracks: { times25: [[100001, "begin"]] } }, req4),
    /invalid think learning state/,
  );
  // Invalid reflect issue > 2 rejected
  await assert.rejects(
    () => sync("save", "think-v1", null, { version: 1, tracks: { times25: [[20818, "begin"], [20818, "reflect", 5]] } }, req4),
    /invalid think learning state/,
  );
  const tLegacy = await dev1.save("think-v1", legacyBook, { expectedVersion: null });
  assert.equal(tLegacy.ok, true);
  let book2 = record(legacyBook, "times25", [20818, "next"]);
  const withIds = attachThinkEventIds(book2);
  const tUpgraded = await dev1.save("think-v1", withIds);
  assert.equal(tUpgraded.ok, true);
  const dev2Think = await dev2.restore("think-v1", legacyBook);
  assert.equal(dev2Think.ok, true);
  assert.equal(dev2Think.action, "download");
  assert.deepEqual(dev2Think.state.eventIds, withIds.eventIds);

  // Rewriting a move or eventId rejected
  const tamperedThink = structuredClone(withIds);
  tamperedThink.tracks.times25[1] = [20818, "answer", 999, 3];
  await asRole(userA);
  await assert.rejects(() => sync("save", "think-v1", tUpgraded.envelope.version, tamperedThink, req5), /think event conflict/);
  const tamperedId = structuredClone(withIds);
  tamperedId.eventIds.times25[0] = "changed-id";
  await assert.rejects(() => sync("save", "think-v1", tUpgraded.envelope.version, tamperedId, req5), /think event id conflict/);

  // Verify explicit post-apply rollback DDL drops RC4 cleanly and preserves rc1_backups
  await db.exec("reset role;" + rollbackSql);
  assert.equal(await one("select to_regclass('witlap_private.learning_backups') is null v"), true);
  await asRole(userA);
  assert.equal((await one("select public.witlap_rc1_sync('read', null, null) v")).version, rc1Res.version);

  console.log(
    "PASS RC4 end-to-end DB + adapter: rollback, anon/empty-JWT denial, zero direct writes, two-device sync/restore, lost-response idempotency, key-order invariance, recycled requestId conflict, simulated simultaneous first save, two-account isolation, guest copy preserving original, invalid nested/date/outcome checks, immutability, unfinished review completion, legacy think-v1 upgrade to eventIds, and explicit post-apply rollback preserving rc1_backups",
  );
} finally {
  await db.close();
}
