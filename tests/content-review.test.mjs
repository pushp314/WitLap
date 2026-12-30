import { test } from "node:test";
import assert from "node:assert/strict";
import { createSandbox } from "../tools/content/sandbox.mjs";
import { encode, syntheticBatch, syntheticPolicy } from "../tools/content/synthetic.mjs";

const fresh = (change, policy) => {
  const b = syntheticBatch();
  change(b);
  return createSandbox(policy).preview(encode(b));
};
const rejects = (r, code) => {
  assert.equal(r.eligible, false);
  assert.equal(r.digest, null);
  assert.ok(r.errors.some(x => x.code === code), code + " missing in " + JSON.stringify(r.errors.slice(0, 4)));
};
const changeFirst = (b, key = "D") => {
  b.batch_revision++;
  const q = b.items[0];
  q.key = key;
  q.revision++;
  b.reviews[0].blind_answer = key;
  for (const r of [b.days[0].slots[0], b.reviews[0], b.exposure_map[0]]) r.revision = q.revision;
  b.practice_links[0].source_revision = q.revision;
};

test("V5.2B | reproducible 7+7 preview across leap day, read-only and no answer-bearing fields", () => {
  const s = createSandbox(), b = syntheticBatch(), bytes = encode(b), report = s.preview(bytes);
  assert.deepEqual(report.errors, []);
  assert.equal(report.digest, "ab6f1855167a5874da48274cf8c2d4228c5c62298356a1024f4b18148e3e52a4");
  assert.equal(report.digest, s.preview(encode(Object.fromEntries(Object.entries(b).reverse()))).digest);
  assert.equal(report.preview[5].date, "2040-02-29");
  assert.equal(report.preview[7].role, "reserve");
  assert.deepEqual(report.coverage.map(x => x.complete_days), [7, 7]);
  assert.deepEqual(report.inventory, { reviewed: 70 });
  assert.deepEqual(report.practice, { matched: 4, unmatched: 66, missing_skills: [] });
  assert.equal(report.preview.flatMap(d => d.slots).length, 70);
  assert.doesNotMatch(JSON.stringify(report), /"key":|"option_id":|"prompt":|Protected example|Synthetic derivation/);
  assert.deepEqual(s.events(), []);
  assert.equal(s.pinned(b.items[0].root_id, 1), null);
  assert.equal(s.verify(bytes), false);
});

test("V5.2B | reject missing, reordered, reused, orphaned and ambiguous references", () => {
  for (const [change, code] of [
    [b => b.days.pop(), "MISSING_DAY"],
    [b => b.days[3].slots.splice(1, 1), "MISSING_SLOT"],
    [b => b.days[4].slots[1].slot = 1, "DUPLICATE_SLOT"],
    [b => b.days[0].slots.reverse(), "SLOT_ORDER"],
    [b => b.days[7].role = "scheduled", "DAY_ORDER_DATE_OR_ROLE"],
    [b => b.days[2].proposed_date = b.days[1].proposed_date, "DAY_ORDER_DATE_OR_ROLE"],
    [b => b.first_date = "2041-02-29", "INVALID_IST_DATE"],
    [b => b.days[0].slots[0].revision++, "MISSING_REVISION"],
    [b => b.days[5].slots[0] = b.days[1].slots[0], "DUPLICATE_ROOT"],
    [b => b.days[5].slots[0] = b.days[1].slots[0], "ORPHAN_RECORD"],
    [b => b.items[1] = b.items[0], "DUPLICATE_ITEMS"],
    [b => b.reviews[2] = b.reviews[0], "DUPLICATE_REVIEWS"],
    [b => b.reviews.pop(), "MISSING_REVIEW"],
    [b => b.exposure_map.pop(), "EXPOSURE_UNCLEARED"],
    [b => b.items[0].level = "Stretch", "LEVEL_MIX"],
  ]) rejects(fresh(change), code);
  const s = createSandbox(), undated = encode(syntheticBatch(null));
  const r = s.preview(undated);
  assert.equal(r.warnings[0].code, "UNDATED");
  assert.equal(r.digest, null);
  assert.throws(() => s.simulateApproval(undated, null), /INELIGIBLE/);
});

test("V5.2B | text, altered amounts, template reuse and group aliases across both weeks", () => {
  const result = fresh(b => {
    b.items[0].prompt = "Café  19%?".normalize("NFC");
    b.items[65].prompt = "CAFÉ 19!";
  });
  rejects(result, "DUPLICATE_TEXT");
  assert.deepEqual(result.coverage.map(w => w.complete_days), [6, 6]);
  rejects(fresh(b => {
    b.items[2].prompt = "Calculate 12 times 38";
    b.items[67].prompt = "CALCULATE １２ times 92!";
  }), "NEAR_TEMPLATE");
  rejects(fresh(b => b.items[34].template_id = b.items[67].template_id.toLowerCase()), "NEAR_TEMPLATE");
  rejects(fresh(b => b.items[10].exposure_group = b.items[57].exposure_group), "SHARED_EXPOSURE_GROUP");
});

test("V5.2B | all protected pools, prior days and cross-week family recency fail closed", () => {
  const p = syntheticPolicy();
  for (const x of p.exclusions) {
    const r = fresh(b => b.items[19].source_ref = b.reviews[19].provenance = x.root_id, p);
    rejects(r, "PROTECTED_SOURCE");
  }
  rejects(fresh(b => b.items[3].prompt = p.exclusions[3].prompt), "PROTECTED_SOURCE");
  rejects(fresh(b => b.items[0].template_id = p.practice[0].template_id), "PRACTICE_COLLISION");
  for (const day of [0, 1, 2]) {
    const policy = syntheticPolicy();
    policy.previous_days[day].push("faa");
    rejects(fresh(() => {}, policy), "FAMILY_RECENCY");
  }
  for (const earlier of [30, 25, 20, 36])
    rejects(fresh(b => b.items[35].family_id = b.items[earlier].family_id), "FAMILY_RECENCY");
  assert.doesNotThrow(() => createSandbox(p));
  p.exclusions.pop();
  assert.throws(() => createSandbox(p), /INCOMPLETE_POLICY/);
});

test("V5.2B | method instruction needs a source, exact, near or unknown exposure blocks entry", () => {
  for (const relation of ["exact", "near-template", "unknown", "method-only"])
    rejects(fresh(b => b.exposure_map[2].relation = relation), "EXPOSURE_UNCLEARED");
  const r = fresh(b => Object.assign(b.exposure_map[2], { relation: "method-only", related_source_ids: ["SIM-LESSON"] }));
  assert.equal(r.eligible, true);
  assert.equal(r.preview[0].slots[2].slot, 3);
});

test("V5.2B | isolate a withdrawn scheduled item and unknown reserve, no silent refill or invented level", () => {
  const r = fresh(b => {
    b.items[17].review_status = "withdrawn";
    b.exposure_map[39].relation = "unknown";
  });
  rejects(r, "EXPOSURE_UNCLEARED");
  const [week, reserve] = r.coverage;
  assert.deepEqual([week.complete_days, reserve.complete_days], [6, 6]);
  assert.deepEqual([week.contiguous_days, reserve.contiguous_days], [3, 0]);
  assert.deepEqual(week.by_slot[2], { slot: 3, skill: "Numbers", eligible: 6, missing: 1 });
  assert.deepEqual(week.replacements[0], {
    day: 4, slot: 3, skill: "Numbers", level: "Foundation", family: "FAR", reasons: ["NOT_REVIEWED"],
  });
  assert.deepEqual(reserve.by_skill, { Rates: 1 });
  assert.deepEqual(reserve.by_level, { Core: 1 });
  assert.deepEqual(reserve.by_family, { FAO: 1 });
  assert.deepEqual(r.inventory, { reviewed: 69, withdrawn: 1 });
  const missing = fresh(b => b.items.splice(11, 1));
  assert.deepEqual(missing.coverage[0].by_level, { unknown: 1 });
});

test("V5.2B | key and advice balance are independent per week, globally balanced is insufficient", () => {
  const r = fresh(b => {
    for (const [i, q] of b.items.entries()) {
      if (q.slot === 2) q.key = b.reviews[i].blind_answer = i < 35 ? "Yes" : "No";
      if (q.slot === 4) {
        q.advice.intended_correct = i < 35;
        q.advice.option_id = i < 35 ? q.key : q.key === "Yes" ? "No" : "Yes";
      }
    }
  });
  rejects(r, "WEEK_BALANCE");
  assert.equal(r.errors.filter(e => e.code === "WEEK_BALANCE").length, 4);
  assert.ok(r.errors.every(x => x.detail.change === 3));
  assert.ok(r.coverage.every(x => !x.week_constraints_met));
});

test("V5.2B | optional practice gaps are explicit, mismatched or reserved material is blocked", () => {
  const r = fresh(b => b.practice_links = []);
  assert.equal(r.eligible, true);
  assert.equal(r.practice.matched, 0);
  assert.equal(r.practice.missing_skills.length, 4);
  assert.equal(r.warnings[0].code, "PRACTICE_GAP");
  const policy = syntheticPolicy();
  policy.practice[0].operation = "unrelated";
  rejects(fresh(() => {}, policy), "UNSAFE_PRACTICE");
  rejects(fresh(b => b.practice_links[1].practice_root_id = b.items[41].root_id), "UNSAFE_PRACTICE");
  rejects(fresh(b => b.practice_links[0].changed_condition = b.items[0].decisive_condition), "UNSAFE_PRACTICE");
  rejects(fresh(b => b.practice_links[0].practice_revision++), "UNSAFE_PRACTICE");
  rejects(fresh(b => b.practice_links[0].solution = "unreviewed"), "UNSAFE_PRACTICE");
});

test("V5.2B | digest covers the ordered snapshot, including review, policy and date", () => {
  const s = createSandbox(), bytes = encode(syntheticBatch()), hash = s.preview(bytes).digest;
  for (const mutate of [b => b.items[0].options.reverse(), b => b.reviews[1].review_date = "2040-01-01",
    b => b.items.reverse(), b => b.source_revision++, b => b.practice_links.pop(),
    b => b.items[3].advice.explanation = "Another reason", b => b.items[2].unit = "seats",
    b => Object.assign(b, syntheticBatch("2040-03-01"))]) {
    const b = syntheticBatch();
    mutate(b);
    const changed = encode(b);
    assert.equal(s.preview(changed).eligible, true);
    assert.throws(() => s.simulateApproval(changed, hash), /PREVIEW_CHANGED/);
    assert.equal(s.verify(changed), false);
  }
  const spoof = syntheticBatch();
  spoof.approved_by = "founder";
  assert.throws(() => s.simulateApproval(encode(spoof), hash), /INELIGIBLE/);
  assert.deepEqual(s.events(), []);
  assert.equal(createSandbox().verify(bytes), false);
});

test("V5.2B | simulated withdrawal, stale evidence, replacement, immutable old options and revocation", () => {
  const s = createSandbox(), b = syntheticBatch(), bytes = encode(b), hash = s.preview(bytes).digest;
  assert.equal(s.simulateApproval(bytes, hash), "simulated");
  assert.equal(s.simulateApproval(bytes, hash), "unchanged");
  assert.equal(s.events().length, 1);
  assert.equal(s.verify(bytes), true);
  assert.throws(() => s.withdraw("stale"), /STALE_WITHDRAWAL/);
  const altered = structuredClone(b);
  altered.items[0].options.reverse();
  rejects(s.preview(encode(altered)), "ITEM_REVISION_CONFLICT");
  changeFirst(b);
  const next = encode(b), h2 = s.preview(next).digest;
  assert.ok(h2 && h2 !== hash);
  assert.throws(() => s.simulateApproval(next, h2), /WITHDRAW_FIRST/);
  s.withdraw(hash);
  assert.equal(s.verify(bytes), false);
  assert.throws(() => s.simulateApproval(bytes, hash), /WITHDRAWN/);
  assert.equal(s.simulateApproval(next, h2), "simulated");
  assert.equal(s.pinned(b.items[0].root_id, 1).key, "A");
  assert.equal(s.pinned(b.items[0].root_id, 2).key, "D");
  rejects(s.preview(bytes), "STALE_ITEM");
  const p = syntheticPolicy();
  p.revision = "SIM-REGISTRY-2";
  p.exclusions[4].exposure_group = b.items[0].exposure_group;
  s.replacePolicy(p);
  assert.equal(s.verify(next), false);
  rejects(s.preview(next), "PROTECTED_SOURCE");
  assert.equal(s.pinned(b.items[0].root_id, 2).key, "D");
  assert.deepEqual(s.events().map(e => e.action), ["simulated-approval", "withdrawn", "simulated-approval", "policy-invalidated"]);
});

test("V5.2B | a previous synthetic revision cannot be relabelled as a new root", () => {
  const s = createSandbox(), b = syntheticBatch(), bytes = encode(b);
  s.simulateApproval(bytes, s.preview(bytes).digest);
  b.batch_revision++;
  for (const row of [b.items[2], b.days[0].slots[2], b.reviews[2], b.exposure_map[2]]) row.root_id = "SIM-NEW";
  rejects(s.preview(encode(b)), "HISTORICAL_ALIAS");
});

test("V5.2B | a source labelled method-only needs independent matching evidence", () => {
  const r = fresh(b => Object.assign(b.exposure_map[1], {
    relation: "method-only", related_source_ids: ["SIM-LESSON"],
  }));
  rejects(r, "EXPOSURE_UNCLEARED");
  rejects(fresh(b => {
    b.items[0].prompt = "Synthetic trial alpha beta gamma delta epsilon theta iota kappa lambda";
    b.items[19].prompt = "Trial alpha beta gamma delta epsilon theta iota kappa lambda sample";
  }), "SIMILAR_WORDING");
});

test("V5.2B | no orphaned inventory can manufacture complete days from an empty allocation", () => {
  const r = fresh(b => {
    for (const k of ["items", "days", "reviews", "exposure_map", "practice_links"]) b[k] = [];
  });
  rejects(r, "MISSING_DAY");
  for (const week of r.coverage) {
    assert.equal(week.complete_days, 0);
    assert.equal(week.replacements.length, 35);
    assert.equal(week.by_skill.Numbers, 14);
    assert.equal(week.by_family.unknown, 35);
  }
  assert.equal(r.practice.missing_skills.length, 4);
});

test("V5.2B | a withdrawal at every possible position must block the whole batch", () => {
  const b = syntheticBatch(), s = createSandbox();
  for (const [i, q] of b.items.entries()) {
    q.review_status = "withdrawn";
    const result = s.preview(encode(b));
    rejects(result, "NOT_REVIEWED");
    assert.equal(result.coverage[Number(i >= 35)].complete_days, 6);
    assert.equal(result.coverage[Number(i < 35)].complete_days, 7);
    const gaps = result.coverage.flatMap(w => w.replacements);
    assert.equal(gaps.length, 1);
    assert.equal(gaps[0].slot, i % 5 + 1);
    assert.equal(gaps[0].day, 1 + Math.floor(i / 5));
    q.review_status = "reviewed";
  }
  assert.deepEqual(s.events(), []);
});
