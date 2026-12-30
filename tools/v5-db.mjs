// Disposable, offline PostgreSQL proof. No connection parameters or credentials.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import {
  syntheticBatch,
  syntheticPolicy,
  encode,
} from "./content/synthetic.mjs";
import { createSandbox } from "./content/sandbox.mjs";
import { canonical } from "./content/contract.mjs";

const db = new PGlite();
const one = async (q, a = []) => (await db.query(q, a)).rows[0]?.v;
const sha = (value) => createHash("sha256").update(value).digest("hex");
const gate = sha("local test only");
const move = (op, h, gen) =>
  one("select witlap_v5.transition($1,$2,$3,$4) as v", [op, h, gen, gate]);
const admit = (h) =>
  db.query("insert into witlap_v5.permits values ($1,'synthetic-rehearsal')", [
    h,
  ]);
const stage = (body, h) => one("select witlap_v5.stage($1,$2) as v", [body, h]);
const today = () => one("select public.witlap_v5_today() as v");
try {
  await db.exec(
    "create role anon;create role authenticated;create role service_role bypassrls;",
  );
  const migration = readFileSync("supabase/staging/v5_content.sql", "utf8");
  await db.exec("begin;" + migration + "rollback;");
  assert.equal(
    await one("select to_regnamespace('witlap_v5') is null as v"),
    true,
  );
  await db.exec(migration);
  const day = await one(
    "select to_char(now() at time zone 'Asia/Kolkata','YYYY-MM-DD') as v",
  );
  const batch = syntheticBatch(day),
    policy = syntheticPolicy();
  const body = canonical({ contract: "V5.2B/1", batch, policy }),
    h = sha(body);
  assert.equal(h, createSandbox(policy).preview(encode(batch)).digest);
  await assert.rejects(stage(body, h), /unverified/);
  await admit(h);
  await assert.rejects(stage(body + " ", h), /unverified/);
  assert.equal(await stage(body, h), h);
  assert.equal(await stage(body, h), h);
  assert.equal(await one("select count(*)::int as v from witlap_v5.slots"), 70);
  const conflict = structuredClone(batch);
  conflict.batch_revision = 2;
  conflict.items[2].key = "99";
  const altered = canonical({ contract: "V5.2B/1", batch: conflict, policy });
  await admit(sha(altered));
  await assert.rejects(stage(altered, sha(altered)), /immutable revision/);
  assert.equal(
    await one("select count(*)::int as v from witlap_v5.batches"),
    1,
  );
  for (const table of ["timeline", "revisions", "permits", "batches", "slots"])
    await assert.rejects(
      db.exec("delete from witlap_v5." + table),
      /immutable/,
    );
  const dual = await Promise.allSettled([
    move("simulate", h, 0),
    move("simulate", h, 0),
  ]);
  assert.equal(dual.filter((r) => r.status === "fulfilled").length, 1);
  assert.match(
    String(dual.find((r) => r.status === "rejected").reason),
    /stale generation/,
  );
  assert.equal(
    await one("select count(*)::int as v from witlap_v5.delivery"),
    7,
  );
  for (const role of ["anon", "authenticated", "service_role"]) {
    await db.exec("set role " + role);
    for (const table of [
      "timeline",
      "revisions",
      "permits",
      "batches",
      "slots",
      "delivery",
    ]) {
      await assert.rejects(
        db.exec("select * from witlap_v5." + table),
        /permission denied/,
      );
      await assert.rejects(
        db.exec("delete from witlap_v5." + table),
        /permission denied/,
      );
    }
    await assert.rejects(move("withdraw", h, 1), /permission denied/);
    await assert.rejects(stage(body, h), /permission denied/);
    if (role === "anon") {
      assert.equal(await today(), null);
      for (const ticket of ["wrong", "local test only"]) {
        await db.query("select set_config('request.headers',$1,false)", [
          JSON.stringify({ "x-witlap-stage": ticket }),
        ]);
        const value = await today();
        if (ticket === "wrong") assert.equal(value, null);
        else {
          assert.equal(value.date, day);
          assert.equal(value.cards.length, 5);
          assert.deepEqual(
            value.cards.map((c) => c.key),
            ["A", "No", "37", "No", "40"],
          );
          assert.equal(
            await one("select count(packet)::int as v from witlap_v5.delivery"),
            1,
          );
          assert.doesNotMatch(
            JSON.stringify(value),
            /reviewer|exposure|SIM-BLOCK|reserve|practice_links/,
          );
        }
      }
    } else await assert.rejects(today(), /permission denied/);
    await db.exec("reset role");
  }
  await assert.rejects(move("withdraw", h, 0), /stale/);
  await db.exec("begin");
  await move("withdraw", h, 1);
  assert.equal(await today(), null);
  await db.exec("rollback");
  assert.equal((await today()).release, h);
  await move("withdraw", h, 1);
  assert.equal(await today(), null);
  await assert.rejects(move("simulate", h, 2), /explicit restore/);
  await move("restore", h, 2);
  assert.equal((await today()).release, h);
  assert.equal(
    await one("select count(*)::int as v from witlap_v5.timeline"),
    3,
  );
  assert.equal(
    await one("select count(*)::int as v from witlap_v5.revisions"),
    70,
  );
  console.log(
    "PASS | migration rollback, permits, immutable history, conflicts, CAS, roles, ticket, IST, reserve exclusion, audit, withdrawal and recovery",
  );
} finally {
  await db.close();
}
