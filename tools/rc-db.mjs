import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { dayPacket, workshop } from "./content/week.mjs";
const db = new PGlite();
const first = "20000000-0000-4000-8000-000000000001",
  second = first.slice(0, -1) + "2";
const one = async (sql, params = []) =>
  (await db.query(sql, params)).rows[0]?.v;
const role = (id) =>
  db.exec(
    "reset role;set role authenticated;set request.jwt.claim.sub='" + id + "'",
  );
const sync = (op, rev = null, p = null) =>
  one("select public.witlap_rc1_sync($1,$2,$3) v", [
    op,
    rev,
    p && JSON.stringify(p),
  ]);
const state = {
  schema: 1,
  revision: 0,
  history: [],
  active: null,
  focus: [],
  practice: {},
  memory: {},
  guided: false,
};
const migration =
  readFileSync("supabase/staging/rc1.sql", "utf8") +
  readFileSync("supabase/staging/rc1_exact.sql", "utf8");
try {
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
create schema auth;create table auth.users(id uuid primary key);grant usage on schema auth to authenticated;
create function auth.uid() returns uuid language sql stable as $$select current_setting('request.jwt.claim.sub')::uuid$$;
insert into auth.users values ('${first}'),('${second}');`);
  await db.exec(
    readFileSync("supabase/migrations/20261229171016_reader.sql", "utf8"),
  );
  await db.exec("begin;" + migration + "rollback;");
  assert.equal(
    await one("select to_regclass('witlap_private.rc1_backups') is null v"),
    true,
  );
  await db.exec(migration);
  const upgrade = readFileSync("supabase/staging/rc2_recovery.sql", "utf8");
  await db.exec("begin;" + upgrade + "rollback;");
  assert.ok(
    await one(
      "select 1 v from pg_constraint where conname='rc1_backups_state_check'",
    ),
  );
  await db.exec(upgrade);
  await db.exec("set role anon");
  await assert.rejects(sync("read"), /permission denied/);
  await assert.rejects(
    one("select public.witlap_rc1_shelf() v"),
    /permission denied/,
  );
  await role(first);
  assert.equal(await sync("read"), null);
  for (const invalid of [
    {},
    { ...state, schema: 2 },
    { ...state, secret: "personal" },
    { ...state, history: Array(121).fill(0) },
    { ...state, memory: { blob: "a".repeat(1048577) } },
  ])
    await assert.rejects(sync("save", null, invalid));
  const initial = await sync("save", null, state);
  assert.ok(initial.version && !initial.owner);
  await assert.rejects(sync("save", null, state), /conflict/);
  await role(second);
  assert.equal(await sync("read"), null);
  await assert.rejects(sync("save", initial.version, state), /conflict/);
  await assert.rejects(
    db.exec("delete from witlap_private.rc1_backups"),
    /permission denied/,
  );
  await assert.rejects(
    db.exec(
      `insert into witlap_private.rc1_backups(owner,state) values('${first}','{}')`,
    ),
    /permission denied/,
  );
  await role(first);
  const packet = dayPacket(workshop("2026-12-31"));
  const round = {
    packet,
    phase: "advice",
    locked: "A",
    lines: [],
    reread: false,
    help: false,
  };
  const locked = {
    ...state,
    active: round,
    practice: { P1: { correct: null, assisted: true } },
  };
  const saved = await sync("save", initial.version, locked);
  await assert.rejects(sync("save", initial.version, locked), /conflict/);
  await assert.rejects(
    sync("save", saved.version, {
      ...locked,
      active: { ...locked.active, locked: "B" },
    }),
    /conflict/,
  );
  const completed = {
    ...state,
    history: [
      {
        ...round,
        locked: "",
        phase: "done",
        lines: packet.cards.map((c) => ({
          first: c.key,
          final: c.key,
          help: false,
          reread: false,
        })),
      },
    ],
    focus: [{ day: 1, a: { hit: 22, extra: 1 }, b: { hit: 24, extra: 0 } }],
    practice: { P1: { correct: true, assisted: true } },
  };
  await assert.rejects(
    sync("save", saved.version, {
      ...completed,
      practice: { P1: { correct: true, assisted: false } },
    }),
    /conflict/,
  );
  const done = await sync("save", saved.version, completed);
  const altered = structuredClone(completed);
  altered.history[0].lines.reverse();
  await assert.rejects(
    sync("save", done.version, altered),
    /exact result conflict/,
  );
  for (const bad of [
    { ...completed, focus: [...completed.focus, ...completed.focus] },
    { ...completed, active: round },
    { ...completed, focus: [{ day: 9 }] },
  ])
    await assert.rejects(sync("save", done.version, bad));
  for (const doc of [
    { ...completed, history: [] },
    { ...completed, focus: [] },
  ])
    await assert.rejects(sync("save", done.version, doc), /conflict/);
  assert.deepEqual((await sync("read")).state, completed);
  let rev = done.version;
  const extended = structuredClone(completed);
  for (let i = 1; i <= 120; i++) {
    const lap = structuredClone(completed.history[0]);
    lap.packet.date = new Date(Date.UTC(2026, 11, 31 + i))
      .toISOString()
      .slice(0, 10);
    extended.history.unshift(lap);
    extended.focus.unshift({ ...completed.focus[0], day: i + 1 });
    if ([29, 30, 59, 119].includes(i)) {
      const saved = await sync("save", rev, extended);
      rev = saved.version;
      assert.deepEqual((await sync("read")).state, extended);
      await assert.rejects(
        sync("save", rev, {
          ...extended,
          history: extended.history.slice(0, -1),
        }),
        /conflict/,
      );
    }
  }
  await assert.rejects(sync("save", rev, extended), /capacity/);
  assert.equal((await sync("read")).state.history.length, 120);
  await role(second);
  const helped = {
    ...state,
    active: {
      ...round,
      phase: "ask",
      locked: "",
      lines: completed.history[0].lines.slice(0, 1),
      reread: true,
      help: true,
    },
  };
  const x = await sync("save", null, helped);
  await assert.rejects(sync("save", x.version, completed), /help conflict/);
  const correct = structuredClone(completed);
  Object.assign(correct.history[0].lines[1], { reread: true, help: true });
  await sync("save", x.version, correct);
  await role(first);
  console.log(
    "PASS RC2 migration rollback, exact retrieval 30/31/60/120 laps + Focus, reject 121 and help regression",
  );
  await db.exec(`reset role;insert into witlap_private.books(slug,title,price_paise,page_count)values('test-1','Fixture',100,2);
insert into witlap_private.book_pages values('test-1',1,'first'),('test-1',2,'last');`);
  await assert.rejects(
    db.exec(
      "insert into witlap_private.rc1_editions values('test-1','test',1,repeat('a',64))",
    ),
    /mismatch/,
  );
  await db.exec(`insert into witlap_private.rc1_editions values ('test-1','test',1,encode(sha256(convert_to(jsonb_build_array('test-1','Fixture',100,'INR',jsonb_build_array('first','last'))::text,'UTF8')),'hex'));
update witlap_private.books set published=true;
with o as (insert into witlap_private.orders(buyer,book_slug,request_id,amount_paise,provider_order,provider_payment,state)
values('${first}','test-1',gen_random_uuid(),100,'test_order','test_pay','captured') returning *)
insert into witlap_private.entitlements(order_id,buyer,book_slug) select id,buyer,book_slug from o;`);
  for (const statement of [
    "update witlap_private.books set title='other'",
    "update witlap_private.book_pages set body='other'",
    "delete from witlap_private.rc1_editions",
  ])
    await assert.rejects(db.exec(statement), /sealed/);
  const shelf = () => one("select public.witlap_rc1_shelf() v");
  const page = (n) => one("select public.read_book_page('test-1',$1) v", [n]);
  await role(first);
  assert.equal((await shelf()).length, 1);
  assert.equal((await page(2)).body, "last");
  assert.equal(await page(3), null);
  await role(second);
  assert.equal(await page(1), null);
  assert.deepEqual(await shelf(), []);
  await db.exec("reset role;update witlap_private.orders set state='refunded'");
  await role(first);
  assert.equal(await page(1), null);
  assert.deepEqual(await shelf(), []);
  console.log(
    "PASS RC1 rollback, anonymous denial, two principals, create race, stale CAS, locked answer, Focus, snapshot bounds, edition digest, sealed pages, catalogue, authorisation and refund",
  );
} finally {
  await db.close();
}
