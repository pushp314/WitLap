import { createSandbox, syntheticBatch, encode } from "./intake.mjs";
import fs from "node:fs";
const s = createSandbox(),
  batch = syntheticBatch(),
  original = encode(batch),
  v = s.preview(original);
function measure(mutate) {
  const b = structuredClone(batch);
  mutate(b);
  const r = s.preview(encode(b));
  return {
    eligible: r.eligible,
    days: r.coverage.map((w) => w.complete_days),
    coverage: r.coverage.map((x) => x.contiguous_days),
    reasons: [...new Set(r.errors.map((x) => x.code))],
  };
}
const group = {
  accepted: measure(() => {}),
  missing: measure((b) => {
    b.items[17].review_status = "withdrawn";
    b.exposure_map[39].relation = "unknown";
  }),
  questionWithdrawal: measure((b) => (b.items[17].review_status = "withdrawn")),
  unknown: measure((b) => (b.exposure_map[39].relation = "unknown")),
};
function attempt(f) {
  try {
    return f();
  } catch (e) {
    return e.message;
  }
}
const changed = structuredClone(batch);
changed.items[0].prompt += " Revised";
group.stale = attempt(() => s.simulateApproval(encode(changed), v.digest));
group.valid = s.simulateApproval(original, v.digest);
const q = batch.items[0],
  root = q.root_id;
group.immutable = attempt(() => {
  s.pinned(root, 1).key = "D";
  return false;
});
s.withdraw(v.digest);
group.withdrawn = s.verify(original);
batch.batch_revision++;
q.revision++;
q.key = "D";
batch.reviews[0].blind_answer = "D";
for (const a of [
  batch.days[0].slots[0],
  batch.reviews[0],
  batch.exposure_map[0],
])
  a.revision = q.revision;
batch.practice_links[0].source_revision = q.revision;
const rev = encode(batch);
s.simulateApproval(rev, s.preview(rev).digest);
group.pinned = [s.pinned(root, 1).key, s.pinned(root, 2).key];
group.history = s.events();
fs.mkdirSync("runs", { recursive: true });
fs.writeFileSync("runs/approval.json", JSON.stringify(group, null, 2));
console.log(group);
