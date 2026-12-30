import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkQuestion, checkReview, dateAt, digest, normalizeUint, parseBatch, refOf,
} from "../tools/content/contract.mjs";
import { history } from "../tools/content/identity.mjs";
import { encode, syntheticBatch } from "../tools/content/synthetic.mjs";

test("V5.2A | 70 distinct synthetic identities, five ordered slots and two advice locks", () => {
  const { batch: b, errors } = parseBatch(encode(syntheticBatch()));
  assert.deepEqual(errors, []);
  assert.equal(new Set(b.items.map(refOf)).size, 70);
  assert.equal(new Set(b.items.map(q => q.root_id)).size, 70);
  for (const [i, q] of b.items.entries()) {
    checkQuestion(q, assert.fail);
    checkReview(q, b.reviews[i], assert.fail);
    assert.equal(Boolean(q.advice), [1, 4].includes(q.slot));
    assert.equal(q.slot, i % 5 + 1);
  }
  assert.throws(() => { b.items[0].options[0].id = "X"; });
  assert.equal(dateAt("2040-02-24", 6), "2040-03-01");
  assert.equal(dateAt("2039-02-29", 1), null);
});

test("V5.2A | reject ambiguous, malformed, oversized and non-UTF8 input before hashing", () => {
  const reject = (bytes, code) => assert.equal(parseBatch(bytes).errors[0].code, code);
  reject(new Uint8Array(2_000_001), "INPUT_SIZE_OR_TYPE");
  reject(Uint8Array.of(255), "INVALID_UTF8");
  reject(Buffer.from("[".repeat(18)), "TOO_DEEP");
  reject(Buffer.from('{"a":true,"\\u0061":false}'), "DUPLICATE_JSON_FIELD");
  reject(Buffer.from('{"revision":1.00000000000000001}'), "INVALID_JSON_OR_SCALAR");
  reject(Buffer.from("truncated"), "INVALID_JSON_OR_SCALAR");
  reject(encode({ kind: "Private non-importable contract fixtures" }), "UNEXPECTED_FIELD");
  const b = syntheticBatch();
  b.items[4].prompt = 'Quoted "message": [ { ]';
  assert.deepEqual(parseBatch(encode(b)).errors, []);
  b.items[4].approved = true;
  reject(encode(b), "UNEXPECTED_FIELD");
  delete b.items[4].approved;
  for (const bad of ["=cmd", "<b>tag</b>", "x\u202e", " ", "a\n", "\ud800"]) {
    b.items[4].prompt = bad;
    assert.ok(parseBatch(encode(b)).errors.length);
  }
});

test("V5.2A | numeric submissions retain the V4 boundary, stored keys must be canonical", () => {
  assert.equal(normalizeUint("000037"), "37");
  assert.equal(normalizeUint("000000"), "0");
  assert.equal(normalizeUint("999999"), "999999");
  for (const v of ["1234567", "-1", "3.7", "1e2", "", 37, " 3", "3\n", "３"])
    assert.equal(normalizeUint(v), null);
  const q = syntheticBatch().items[2];
  q.key = "000037";
  const failures = [];
  checkQuestion(q, c => failures.push(c));
  assert.deepEqual(failures, ["NUMERIC_KEY_OR_UNIT"]);
});

test("V5.2A | format, blind review, rights, independent authorship and scripted key checks", () => {
  const b = syntheticBatch();
  for (const [i, patch, issue] of [
    [0, { key: "Z" }, "CHOICE_KEY"], [1, { passage: null }, "PASSAGE"],
    [0, { advice: null }, "ADVICE_SLOT"], [3, { advice: { ...b.items[3].advice, option_id: "X" } }, "ADVICE_KEY"],
    [0, { advice: { ...b.items[0].advice, intended_correct: true } }, "ADVICE_KEY"],
    [4, { unit: null }, "NUMERIC_KEY_OR_UNIT"], [1, { skill: "Rates" }, "SLOT_FORMAT"],
    [3, { options: [{ id: "Yes", label: "No" }, { id: "No", label: "Yes" }] }, "BINARY"],
    [0, { options: Array(4).fill({ id: "A", label: "A" }) }, "DUPLICATE_OPTION"],
  ]) {
    const errors = [];
    checkQuestion({ ...b.items[i], ...patch }, c => errors.push(c));
    assert.ok(errors.includes(issue));
  }
  for (const patch of [{ blind_answer: "D" }, { disposition: "hold" }, { independent_reviewer_ref: "writer" },
    { units_and_bounds_check: "unknown" }, { unresolved_issues: ["open"] }, { counterexample_test: "fail" }]) {
    const errors = [];
    checkReview(b.items[0], { ...b.reviews[0], ...patch }, c => errors.push(c));
    assert.deepEqual(errors, ["REVIEW_HOLD"]);
  }
  b.items[1].rights_status = "unlicensed";
  assert.ok(parseBatch(encode(b)).errors.length);
});

test("V5.2A | revision changes pin original keys, option order and content without mutating history", () => {
  const h = history(), b = syntheticBatch(), q = b.items[0];
  h.remember(b);
  h.remember(b);
  const archived = h.at(q.root_id, 1), hash = digest(archived);
  q.key = "C";
  assert.throws(() => h.remember(b), /BATCH_REVISION_CONFLICT/);
  b.batch_revision++;
  assert.throws(() => h.remember(b), /ITEM_REVISION_CONFLICT/);
  q.revision = 3;
  assert.throws(() => h.remember(b), /ITEM_REVISION_GAP/);
  q.revision = 2;
  q.options.reverse();
  h.remember(b);
  assert.equal(h.at(q.root_id, 2).key, "C");
  assert.equal(archived.key, "A");
  assert.equal(archived.options[0].id, "A");
  assert.equal(digest(archived), hash);
  assert.equal(h.at(q.root_id, 99), null);
  assert.throws(() => { archived.key = "D"; });
  b.batch_revision++;
  q.revision++;
  q.operation = "other";
  assert.throws(() => h.remember(b), /ROOT_REASSIGNED/);
  assert.equal(h.at(q.root_id, 3), null);
});
