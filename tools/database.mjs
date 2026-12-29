// Run in a disposable PostgreSQL engine. See README for a dev-only install.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const pg = new PGlite();
try {
  const user1 = "dec00000-0000-0000-0000-000000000001",
    user2 = "dec00000-0000-0000-0000-000000000002";
  await pg.exec(`create role anon;create role authenticated;create role service_role bypassrls;
 create schema auth;create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$select current_setting('request.jwt.claim.sub')::uuid$$;
 grant usage on schema auth to authenticated;
 insert into auth.users values ('${user1}'),('${user2}');`);
  for (const n of [
    "20261229170957_beta",
    "20261229171008_progress",
    "20261229171016_reader",
    "20261229231657_rls_auto_enable_hardening",
  ])
    await pg.exec(readFileSync("supabase/migrations/" + n + ".sql", "utf8"));
  const run = (q) => pg.query(q).then((r) => r.rows);
  await pg.exec("set role anon");
  for (const table of ["lap_backups", "plus_interest", "beta_signups"])
    await assert.rejects(
      run("select * from public." + table),
      /permission denied/,
    );
  await pg.exec(
    `reset role;set role authenticated;set request.jwt.claim.sub='${user1}'`,
  );
  const data = `'{"history":[],"lap":{},"start":1}'`;
  const [{ revision: a, user_id }] = await run(
    `insert into lap_backups(payload) values(${data}) returning *`,
  );
  assert.equal(user_id, user1);
  await assert.rejects(run("select * from beta_signups"), /permission denied/);
  await run("insert into plus_interest(monthly_inr) values(149) returning *");
  await assert.rejects(
    run(`update lap_backups set payload='{}'`),
    /constraint/,
  );
  await assert.rejects(
    run(`update lap_backups set user_id='${user2}'`),
    /permission denied/,
  );
  await pg.exec(`set request.jwt.claim.sub='${user2}'`);
  for (const table of ["lap_backups", "plus_interest"]) {
    assert.equal((await run("select * from " + table)).length, 0);
    assert.equal(
      (await run("delete from " + table + " returning *")).length,
      0,
    );
  }
  assert.equal(
    (await run(`update lap_backups set payload=${data} returning *`)).length,
    0,
  );
  await pg.exec(`set request.jwt.claim.sub='${user1}'`);
  const update = `update lap_backups set payload=${data} where revision='${a}' returning *`;
  const [{ revision: b }] = await run(update);
  assert.notEqual(a, b);
  assert.equal((await run(update)).length, 0);
  assert.equal(
    (await run(`delete from lap_backups where revision='${b}' returning *`))
      .length,
    1,
  );
  assert.equal((await run(`delete from plus_interest returning *`)).length, 1);
  console.log(
    "PASS: migrations, RLS, two accounts, guest restrictions, stale revisions, constraints, interest and owner deletion",
  );
  const read = async (n = 1) =>
    (await run(`select public.read_book_page('sample',${n}) as page`))[0].page;
  const as = async (sub) =>
    pg.exec(
      `reset role; set role authenticated; set request.jwt.claim.sub='${sub}'`,
    );
  const order = "aaaa0000-0000-4000-a000-000000000007";
  await pg.exec(`reset role;
    insert into witlap_private.books values ('sample','Example',100,'INR',2,true);
    insert into witlap_private.book_pages values ('sample',1,'Page one'),('sample',2,'Page two');
    insert into witlap_private.orders(id,buyer,book_slug,request_id,amount_paise)
      values ('${order}','${user1}','sample',gen_random_uuid(),100);
    set role anon`);
  await assert.rejects(read(), /permission denied/);
  await as(user1);
  for (const t of [
    "books",
    "book_pages",
    "orders",
    "payment_events",
    "entitlements",
  ])
    await assert.rejects(
      run("select * from witlap_private." + t),
      /permission denied/,
    );
  await assert.rejects(
    run("update witlap_private.orders set state='captured'"),
    /permission denied/,
  );
  assert.equal(await read(), null);
  await pg.exec("reset role");
  await assert.rejects(
    run(
      `insert into witlap_private.entitlements(order_id,buyer,book_slug) values('${order}','${user2}','sample')`,
    ),
    /foreign key/,
  );
  await pg.exec(
    `insert into witlap_private.entitlements(order_id,buyer,book_slug) values('${order}','${user1}','sample')`,
  );
  await as(user1);
  assert.equal(await read(), null);
  await pg.exec(
    `reset role; update witlap_private.orders set provider_order='ord_test',provider_payment='pay_test',state='captured'`,
  );
  await as(user1);
  assert.deepEqual(await read(2), { body: "Page two", total: 2 });
  for (const n of [0, 3, 5001]) assert.equal(await read(n), null);
  await as(user2);
  assert.equal(await read(), null);
  for (const change of [
    "update books set published=false",
    "update orders set state='refunded'",
    "update entitlements set revoked_at=now()",
  ]) {
    await pg.exec(
      "reset role; begin; update witlap_private." + change.substring(7),
    );
    await as(user1);
    assert.equal(await read(), null);
    await pg.exec("rollback");
  }
  await as(user1);
  assert.deepEqual(await read(), { body: "Page one", total: 2 });
  console.log(
    "PASS: reader roles, ownership, cross-account access, page bounds, pending, capture, unpublish, refund and revocation",
  );
  // Verify rls_auto_enable hardening revokes PUBLIC/anon/authenticated while preserving service_role and is idempotent.
  await pg.exec(`reset role;
    create function public.rls_auto_enable() returns event_trigger
      language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
      begin null; end; $$;
    grant execute on function public.rls_auto_enable() to public, anon, authenticated, service_role;`);
  const hardenSql = readFileSync(
    "supabase/migrations/20261229231657_rls_auto_enable_hardening.sql",
    "utf8",
  );
  await pg.exec(hardenSql);
  await pg.exec(hardenSql);
  const [{ anon_exec, auth_exec, svc_exec }] = await run(`
    select
      has_function_privilege('anon', 'public.rls_auto_enable()', 'EXECUTE') as anon_exec,
      has_function_privilege('authenticated', 'public.rls_auto_enable()', 'EXECUTE') as auth_exec,
      has_function_privilege('service_role', 'public.rls_auto_enable()', 'EXECUTE') as svc_exec`);
  assert.equal(anon_exec, false);
  assert.equal(auth_exec, false);
  assert.equal(svc_exec, true);
  console.log(
    "PASS: rls_auto_enable hardening revokes PUBLIC/anon/authenticated, preserves service_role, and is idempotent",
  );
} finally {
  await pg.close();
}
