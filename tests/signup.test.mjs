import { test } from "node:test";
import assert from "node:assert/strict";
import { handle } from "../supabase/functions/beta-signup/handler.ts";
const origin = "https://playwithlap.tech";
const env = (k) =>
  ({
    APP_ORIGIN: origin,
    SUPABASE_URL: "https://test.invalid",
    SUPABASE_SERVICE_ROLE_KEY: "example",
    TURNSTILE_SECRET_KEY: "test",
  })[k];
const data = { consent: true, token: "opaque", email: " Example@Example.com " };
const req = (body = data, host = origin) =>
  new Request("https://test.invalid", {
    method: "POST",
    headers: { origin: host, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
const valid = { success: true, action: "beta", hostname: "playwithlap.tech" };
test("Reject unrelated origin, missing consent, oversized submissions and configuration gaps", async () => {
  let requests = 0;
  const attempt = async (r, e = env) =>
    (
      await handle(r, e, () => {
        requests++;
        throw Error();
      })
    ).status;
  assert.equal(await attempt(req(data, "https://evil.invalid")), 403);
  assert.equal(await attempt(req({ ...data, consent: false })), 400);
  assert.equal(await attempt(req({ ...data, email: "sample" })), 400);
  assert.equal(await attempt(req({ ...data, token: "t".repeat(5000) })), 413);
  assert.equal(
    await attempt(req(), (k) => (k === "APP_ORIGIN" ? origin : undefined)),
    503,
  );
  assert.equal(requests, 0);
});
test("Check challenge hostname and action before writing", async () => {
  for (const result of [
    { ...valid, success: false },
    { ...valid, action: "other" },
    { ...valid, hostname: "example.com" },
  ]) {
    let calls = 0;
    assert.equal(
      (
        await handle(req(), env, async () => {
          calls++;
          return Response.json(result);
        })
      ).status,
      403,
    );
    assert.equal(calls, 1);
  }
});
test("Only normalized email reaches the database. No success on failed write", async () => {
  for (const status of [201, 409, 500]) {
    const calls = [];
    const answer = await handle(req(), env, async (url, init) => {
      calls.push({ url, init });
      return calls.length === 1
        ? Response.json(valid)
        : new Response(null, { status });
    });
    assert.equal(calls.length, 2);
    assert.deepEqual(JSON.parse(calls[1].init.body), {
      email: "example@example.com",
    });
    assert.match(calls[1].init.headers.Prefer, /ignore-duplicates/);
    assert.deepEqual(await answer.json(), { ok: status === 201 });
  }
});
