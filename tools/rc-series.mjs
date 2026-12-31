import assert from "node:assert/strict";
import worker from "../.wrangler/v5/stage.mjs";
import { grade } from "../src/rc/series.ts";
const host = "witlap-staging.pusprajsharma314.workers.dev";
const load = (k, enabled = true, h = "localhost", headers = {}) =>
  worker.fetch(new Request("https://" + h + "/v5/series/" + k, { headers }), {
    PIP_SERIES: enabled ? "true" : "false",
    PIP_R1: "true",
  });
const get = async (k) => (await load(k + ".json")).json();
const index = await get("index");
assert.equal(index.length, 16);
for (const path of [
  "index.json",
  "R1.mp4",
  "workbook.pdf",
  "R1.json",
  "R1.vtt",
  "R10.jpg",
]) {
  assert.equal((await load(path, true, host)).status, 404);
  assert.equal((await load(path, false)).status, 404);
  assert.equal(
    (await load(path)).headers.get("cache-control"),
    "private, no-store",
  );
}
let count = 0;
for (const l of index) {
  const item = await get(l.id);
  if (l.id !== "X") {
    assert.equal(item.steps.length, 3);
    assert.equal(item.transcript.length, 6);
    assert.equal(
      (await load(l.id + ".mp4", true, "localhost", { range: "bytes=0-11" }))
        .status,
      206,
    );
  }
  for (const t of item.items) {
    assert.equal(grade(t, [t.key].flat()), true, t.id);
    assert.equal(grade(t, []), false);
    assert.equal(grade(t, ["invalid"]), false);
    if (t.mode === "lights") {
      assert(grade(t, [...t.key].reverse()));
      assert(!grade(t, [...t.key, ...t.key]));
    }
    if (t.mode === "num") {
      assert(!grade(t, [t.key + " kg"]));
      assert(!grade(t, [t.key + "e0"]));
    }
    count++;
  }
}
assert.equal(count, 51);
console.log(
  "PASS 51 canonical responses, negative cases, 15 byte ranges, disabled feature and staging-host denials",
);
