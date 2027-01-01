// Local PGlite verification for supabase/staging/rc4_learning_sync.sql.
// Tests rollback safety, zero direct writes, owner isolation, CAS, idempotent retries,
// immutability, legitimate completion of unfinished reviews, and coexistence with rc1_backups.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import {
  advanceRatesSession,
  createRatesSession,
} from "../src/think/rates.ts";
import { emptyBook, record } from "../src/think/engine.ts";
import { attachThinkEventIds, rebindGuestRatesSession } from "../src/rc/learning-sync.ts";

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
const ok = (res) => {
  assert.equal(res.ok, true, JSON.stringify(res));
  return res.session;
};

const T0 = Date.parse("2026-12-31T18:25:00Z"); // 2026-12-31 23:55 IST
const T1 = Date.parse("2026-12-31T18:30:00Z"); // 2027-01-01 00:00 IST

const rc1Sql =
  readFileSync("supabase/staging/rc1.sql", "utf8") +
  readFileSync("supabase/staging/rc1_exact.sql", "utf8") +
  readFileSync("supabase/staging/rc2_recovery.sql", "utf8");
const rc4Sql = readFileSync("supabase/staging/rc4_learning_sync.sql", "utf8");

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

  // Verify additive migration rollback leaves zero trace and rc1_backups intact
  await db.exec("begin;" + rc4Sql + "rollback;");
  assert.equal(
    await one("select to_regclass('witlap_private.learning_backups') is null v"),
    true,
  );
  assert.equal(
    await one("select to_regclass('witlap_private.rc1_backups') is not null v"),
    true,
  );

  // Apply migration cleanly
  await db.exec(rc4Sql);

  // Anonymous denied
  await db.exec("reset role; set role anon;");
  await assert.rejects(() => sync("read", "rates-hour-v1"), /permission denied/);
  await assert.rejects(() => sync("read", "think-v1"), /permission denied/);

  // Authenticated with empty JWT claim denied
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
  await assert.rejects(
    db.exec("update witlap_private.learning_backups set state = '{}'"),
    /permission denied/,
  );
  await assert.rejects(
    db.exec("delete from witlap_private.learning_backups"),
    /permission denied/,
  );

  // Initially empty for user A
  assert.equal(await sync("read", "rates-hour-v1"), null);
  assert.equal(await sync("read", "think-v1"), null);

  // Guest session rejected until explicitly rebound to account:userA
  const guestSession = ok(
    createRatesSession({ owner: "guest", atMs: T0, sessionId: "rates-guest-0001" }),
  );
  await assert.rejects(
    () => sync("save", "rates-hour-v1", null, guestSession, req1),
    /invalid rates learning state/,
  );
  const copied = rebindGuestRatesSession(guestSession, `account:${userA}`);
  assert.equal(copied.ok, true);
  assert.equal(copied.guestOriginal.source.owner, "guest");
  assert.equal(copied.accountCopy.source.owner, `account:${userA}`);

  // Reject extra/PII fields and forged coach independent credit
  await assert.rejects(
    () => sync("save", "rates-hour-v1", null, { ...copied.accountCopy, email: "a@example.invalid" }, req1),
    /invalid rates learning state/,
  );

  // First save + idempotent retry after simulated dropped network response
  const s1 = await sync("save", "rates-hour-v1", null, copied.accountCopy, req1);
  assert.ok(s1.version && !s1.owner && !s1.last_request_id);
  const s1Retry = await sync("save", "rates-hour-v1", null, copied.accountCopy, req1);
  assert.equal(s1Retry.version, s1.version);
  // Reusing same request_id with DIFFERENT payload fails closed
  const advanced1 = ok(
    advanceRatesSession(copied.accountCopy, { type: "declare_guess", value: "smaller", atMs: T0 + 10 }),
  );
  await assert.rejects(
    () => sync("save", "rates-hour-v1", null, advanced1, req1),
    /request id conflict/,
  );
  // Stale expected=null with new request_id fails closed
  await assert.rejects(
    () => sync("save", "rates-hour-v1", null, advanced1, req2),
    /conflict/,
  );

  // User B cannot see or overwrite User A's row
  await asRole(userB);
  assert.equal(await sync("read", "rates-hour-v1"), null);
  await assert.rejects(
    () => sync("save", "rates-hour-v1", s1.version, advanced1, req2),
    /invalid rates learning state|conflict/,
  );

  // User A advances through coach -> application -> summary -> open review (unfinished!)
  await asRole(userA);
  let cur = advanced1;
  cur = ok(advanceRatesSession(cur, { type: "submit_answer", value: "40", atMs: T0 + 20 }));
  // Verify coach forging independentEligible=true fails server-side validation
  const forgedCoach = structuredClone(cur);
  forgedCoach.coach.firstAttempt.independentEligible = true;
  await assert.rejects(
    () => sync("save", "rates-hour-v1", s1.version, forgedCoach, req2),
    /invalid rates learning state/,
  );
  cur = ok(advanceRatesSession(cur, { type: "continue", atMs: T0 + 30 }));
  cur = ok(advanceRatesSession(cur, { type: "submit_answer", value: "27", atMs: T0 + 40 }));
  cur = ok(advanceRatesSession(cur, { type: "continue", atMs: T0 + 50 }));
  cur = ok(advanceRatesSession(cur, { type: "start_review", atMs: T1 }));
  const sOpenRev = await sync("save", "rates-hour-v1", s1.version, cur, req2);
  assert.notEqual(sOpenRev.version, s1.version);

  // Stale CAS write rejected
  await assert.rejects(
    () => sync("save", "rates-hour-v1", s1.version, cur, req3),
    /conflict/,
  );

  // Cannot rewrite completed coach/application firstAttempt
  const rewriteApp = structuredClone(cur);
  rewriteApp.application.firstAttempt.submitted = "99";
  rewriteApp.application.firstAttempt.correct = false;
  rewriteApp.application.firstAttempt.independentSuccess = false;
  await assert.rejects(
    () => sync("save", "rates-hour-v1", sOpenRev.version, rewriteApp, req3),
    /first attempt conflict/,
  );

  // Legitimate completion of the UNFINISHED review slot IS permitted!
  const finishedRev = ok(
    advanceRatesSession(cur, { type: "submit_answer", value: "36", atMs: T1 + 10 }),
  );
  const sDoneRev = await sync("save", "rates-hour-v1", sOpenRev.version, finishedRev, req3);
  assert.equal(sDoneRev.state.reviews[0].firstAttempt.submitted, "36");
  // Idempotent retry on update after dropped response
  assert.equal(
    (await sync("save", "rates-hour-v1", sOpenRev.version, finishedRev, req3)).version,
    sDoneRev.version,
  );
  // Cannot rewrite the NOW-completed review firstAttempt
  const rewriteRev = structuredClone(finishedRev);
  rewriteRev.reviews[0].firstAttempt.submitted = "12";
  rewriteRev.reviews[0].firstAttempt.correct = false;
  rewriteRev.reviews[0].firstAttempt.independentSuccess = false;
  rewriteRev.streak = 0;
  rewriteRev.dueDay = finishedRev.reviews[0].firstAttempt.day + 1;
  await assert.rejects(
    () => sync("save", "rates-hour-v1", sDoneRev.version, rewriteRev, req4),
    /review first attempt conflict/,
  );

  // Cannot shrink exposure.priorItemIds or downgrade unknown -> known
  const shrinkExp = ok(
    createRatesSession({
      owner: `account:${userB}`,
      atMs: T0,
      sessionId: "rates-userb-0001",
      priorExposure: { status: "known", itemIds: ["SYNTH-RATE-APP-1"] },
    }),
  );
  await asRole(userB);
  const sb1 = await sync("save", "rates-hour-v1", null, shrinkExp, req1);
  const dropped = structuredClone(shrinkExp);
  dropped.exposure.priorItemIds = [];
  await assert.rejects(
    () => sync("save", "rates-hour-v1", sb1.version, dropped, req2),
    /exposure history shrink/,
  );

  // think-v1 track: append-only moves + stable eventIds + rejection of rewritten history
  await asRole(userA);
  let book = record(emptyBook(), "times25", [20818, "begin"]);
  book = record(book, "times25", [20818, "answer", 1200, 3]);
  const think1 = attachThinkEventIds(book);
  const tSaved1 = await sync("save", "think-v1", null, think1, req4);
  assert.equal(tSaved1.track_key, "think-v1");

  let book2 = record(book, "times25", [20818, "next"]);
  const think2 = attachThinkEventIds(book2, think1.eventIds);
  const tSaved2 = await sync("save", "think-v1", tSaved1.version, think2, req5);
  assert.equal(tSaved2.state.tracks.times25.length, 3);
  assert.deepEqual(tSaved2.state.eventIds.times25.slice(0, 2), think1.eventIds.times25);

  const tamperedThink = structuredClone(think2);
  tamperedThink.tracks.times25[1] = [20818, "answer", 999, 3];
  await assert.rejects(
    () => sync("save", "think-v1", tSaved2.version, tamperedThink, req1),
    /think event conflict/,
  );

  const tamperedEventId = structuredClone(think2);
  tamperedEventId.eventIds.times25[0] = "other-id";
  await assert.rejects(
    () => sync("save", "think-v1", tSaved2.version, tamperedEventId, req1),
    /think event id conflict/,
  );

  // Verify rc1_backups remains completely independent and writable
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
  const rc1Res = await one("select public.witlap_rc1_sync('save', null, $1) v", [
    JSON.stringify(rc1State),
  ]);
  assert.ok(rc1Res.version);

  console.log(
    "PASS RC4 learning sync DB: rollback, anon denial, zero direct writes, two-account isolation, guest rejection, CAS, idempotent retry, immutability, unfinished review completion, think-v1 eventIds and rc1_backups coexistence",
  );
} finally {
  await db.close();
}
