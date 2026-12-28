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
  for (const n of ["202612280001_beta", "202612280002_progress"])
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
} finally {
  await pg.close();
}
