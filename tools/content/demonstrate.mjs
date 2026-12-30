// Reproducible local proof. Accepts no content, actor or approval arguments.
import assert from "node:assert/strict";
import { schema } from "./contract.mjs";
import { createSandbox } from "./sandbox.mjs";
import { encode, syntheticBatch } from "./synthetic.mjs";

if (process.argv.length === 3 && process.argv[2] === "--schema") {
  console.log(JSON.stringify(schema, null, 2));
} else {
  if (process.argv.length !== 2) throw Error("No import or approval arguments accepted");
  const sandbox = createSandbox();
  const b = syntheticBatch(), bytes = encode(b), report = sandbox.preview(bytes);
  assert.deepEqual(report.errors, []);
  assert.equal(sandbox.verify(bytes), false);
  assert.equal(sandbox.simulateApproval(bytes, report.digest), "simulated");
  assert.equal(sandbox.verify(bytes), true);
  const changed = structuredClone(b);
  changed.items[0].options.reverse();
  assert.equal(sandbox.verify(encode(changed)), false);
  sandbox.withdraw(report.digest);
  assert.equal(sandbox.verify(bytes), false);
  const short = syntheticBatch();
  short.items[17].review_status = "withdrawn";
  short.exposure_map[39].relation = "unknown";
  const gap = createSandbox().preview(encode(short));
  assert.equal(gap.eligible, false);
  assert.deepEqual(gap.coverage.map(x => x.complete_days), [6, 6]);
  console.log(JSON.stringify({
    scope: "synthetic only, no durable approval or scheduling",
    digest: report.digest, complete_days: report.coverage.map(x => x.complete_days),
    practice: report.practice, events: sandbox.events(), shortage: gap.coverage,
  }, null, 2));
}
