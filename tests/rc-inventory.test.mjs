import test from "node:test";
import assert from "node:assert/strict";
import { inspect } from "../tools/rc-inventory.mjs";
import {
  syntheticPolicy,
  syntheticBatch,
  encode,
} from "../tools/content/synthetic.mjs";
import { digest } from "../tools/content/contract.mjs";
import { history } from "../tools/content/identity.mjs";
const policy = { ...syntheticPolicy(), complete: true },
  b = syntheticBatch();
const data = Array.from({ length: 400 }, (_, i) => {
  const k = i % 70,
    root_id = "SIM-X-" + i,
    name = String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26));
  return {
    question: {
      ...b.items[k],
      root_id,
      pool: i < 300 ? "daily" : "practice",
      family_id: "F" + name,
      prompt: "Unique probe " + name,
      template_id: "T" + name,
      exposure_group: "E" + name,
    },
    review: { ...b.reviews[k], root_id },
    exposure: { ...b.exposure_map[k], root_id },
  };
});
const grant = (x) => new Set(x.map(digest));
test("400 segregated fixtures yield 60 candidate days, never a release", () => {
  const out = inspect(encode(data), policy, grant(data));
  assert.deepEqual(out.shortage, { daily: 0, practice: 0 });
  assert.equal(out.completeDays, 60);
  assert.equal(out.publishable, false);
  assert.equal(inspect(encode(data), policy).quarantine.length, 400);
  assert.equal(inspect(encode(data), null, grant(data)).quarantine.length, 400);
});
test("cross-pool duplicates, stale grant, holds and unknown exposure stay out", () => {
  const x = structuredClone(data);
  x[300].question.prompt = x[0].question.prompt;
  x[1].question.source_ref = x[1].review.provenance = "D5-06";
  x[2].exposure.relation = "unknown";
  x[3].question.key = "missing";
  const a = grant(x);
  x[4].question.prompt += " Changed";
  const out = inspect(encode(x), policy, a);
  assert.deepEqual(out.shortage, { daily: 5, practice: 1 });
  assert.deepEqual(out.days[0].refs, []);
  assert.equal(out.completeDays, 59);
  assert.throws(() => inspect(encode([{ ...x[0], approved: true }]), policy));
});
test("immutable revisions and protected exposure groups", () => {
  const ledger = history();
  ledger.remember({
    batch_id: "t",
    batch_revision: 1,
    items: [data[0].question],
  });
  const x = structuredClone(data.slice(0, 2));
  x[0].question.prompt = "Rewritten";
  x[1].question.template_id = policy.exclusions[0].template_id;
  const out = inspect(encode(x), policy, grant(x), ledger);
  assert.ok(out.quarantine[0].reasons.includes("ITEM_REVISION_CONFLICT"));
  assert.ok(out.quarantine[1].reasons.includes("PROTECTED_SOURCE"));
});
