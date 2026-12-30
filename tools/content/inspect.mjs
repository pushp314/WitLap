import {
  checkQuestion, checkReview, dateAt, digest, freeze, levels, parseBatch, refOf, skills, validDate,
} from "./contract.mjs";
import { screen } from "./protection.mjs";

function coverage(days, start, blocked, invalidDays) {
  const slice = days.slice(start, start + 7);
  const gaps = slice.flat().filter(row => row.issues.length);
  const complete = slice.map((rows, i) => !invalidDays.has(start + i) && rows.every(row => !row.issues.length));
  const bySlot = skills.map((skill, i) => {
    const missing = gaps.filter(row => row.slot === i + 1).length;
    return { slot: i + 1, skill, eligible: 7 - missing, missing };
  });
  return {
    role: start ? "reserve" : "scheduled", complete_days: complete.filter(Boolean).length,
    contiguous_days: complete.includes(false) ? complete.indexOf(false) : 7,
    week_constraints_met: !blocked, by_slot: bySlot,
    replacements: gaps.map(row => ({
      day: row.day + 1, slot: row.slot, skill: skills[row.slot - 1],
      level: row.q?.level ?? "unknown", family: row.q?.family_id ?? "unknown", reasons: row.issues,
    })),
    by_skill: tally(gaps.map(row => skills[row.slot - 1])),
    by_level: tally(gaps.map(row => row.q?.level ?? "unknown")),
    by_family: tally(gaps.map(row => row.q?.family_id ?? "unknown")),
  };
}
function tally(values) {
  const counts = new Map();
  for (const key of values) counts.set(key, (counts.get(key) ?? 0) + 1);
  return Object.fromEntries(counts);
}
function balance(rows, slot, field, predicate, fail) {
  const column = rows.map(day => day[slot - 1]);
  const yes = column.filter(row => row.q && predicate(row.q)).length;
  const present = column.filter(row => row.q).length;
  // Partial inventory reports the deficit without guessing the missing answers.
  const change = Math.max(0, yes - 4, present - yes - 4);
  if (change) fail("WEEK_BALANCE", { slot, skill: skills[slot - 1], field, yes, present, change });
  return { slot, field, yes, present };
}

// No allocation, substitution, scheduling or public serialization. The preview contains
// only ordered references and content digests, never keys, advice or protected examples.
export function inspect(bytes, policy, ledger) {
  const { batch: b, errors } = parseBatch(bytes);
  const warnings = [];
  const result = { synthetic_only: true, errors, warnings, digest: null, eligible: false, coverage: null };
  if (!b) return { result: freeze(result) };
  const fail = (path, code, detail) => {
    if (errors.length < 500) errors.push(detail === undefined ? { path, code } : { path, code, detail });
  };
  const warn = (code, detail) => warnings.push({ code, detail });
  if (!b.first_date) warn("UNDATED", "Approval disabled");
  else if (!validDate(b.first_date)) fail("first_date", "INVALID_IST_DATE");

  // Index each collection by the exact immutable pair. All entries must be referenced once.
  const invalid = new Map();
  function invalidate(path, code) {
    if (!invalid.has(path)) invalid.set(path, []);
    invalid.get(path).push(code);
    fail(path, code);
  }
  ledger.check(b, invalidate);
  function index(key, identity) {
    const map = new Map();
    for (const [i, value] of b[key].entries()) {
      const id = identity(value), path = key + "[" + i + "]";
      if (map.has(id)) {
        invalidate(path, "DUPLICATE_" + key.toUpperCase());
        invalidate(map.get(id).path, "DUPLICATE_" + key.toUpperCase());
      } else map.set(id, { path, value });
    }
    return map;
  }
  const items = index("items", q => q.root_id);
  const reviews = index("reviews", refOf), exposures = index("exposure_map", refOf);
  const invalidDays = new Set();
  const seen = new Map(), used = new Set(), days = [], preview = [];
  for (let d = 0; d < 14; d++) {
    const day = b.days[d], path = "days[" + d + "]", role = d < 7 ? "scheduled" : "reserve";
    const dayIssue = (code, detail) => {
      invalidDays.add(d);
      fail(path, code, detail);
    };
    const rows = [], slots = [], proposed = dateAt(b.first_date, d);
    days.push(rows);
    preview.push({ day: d + 1, date: proposed, role, slots });
    if (!day) dayIssue("MISSING_DAY");
    else {
      if (day.role !== role || day.day_index !== d + 1 || day.proposed_date !== proposed)
        dayIssue("DAY_ORDER_DATE_OR_ROLE");
      if (day.slots.some((value, i) => value.slot !== i + 1)) dayIssue("SLOT_ORDER");
    }
    for (let s = 1; s <= 5; s++) {
      const cell = path + ".slots[" + (s - 1) + "]", issues = [];
      const reject = (code, detail) => {
        if (!issues.includes(code)) {
          issues.push(code);
          fail(cell, code, detail);
        }
      };
      const row = { slot: s, day: d, path: cell, issues, reject };
      rows.push(row);
      const refs = day?.slots.filter(x => x.slot === s) ?? [];
      if (refs.length !== 1) { reject(refs.length ? "DUPLICATE_SLOT" : "MISSING_SLOT"); continue; }
      const [ref] = refs, id = refOf(ref), found = items.get(ref.root_id);
      const existing = seen.get(ref.root_id);
      if (existing) {
        reject("DUPLICATE_ROOT", existing.path);
        existing.reject("DUPLICATE_ROOT", cell);
      }
      seen.set(ref.root_id, row);
      if (!found || refOf(found.value) !== id) { reject("MISSING_REVISION"); continue; }
      const q = found.value, review = reviews.get(id), exposure = exposures.get(id);
      used.add(id);
      row.q = q;
      row.exposure = exposure?.value;
      slots.push({ slot: s, ref: id, content_digest: digest(q) });
      if (q.slot !== s) reject("SLOT_MISMATCH");
      for (const entry of [found, review, exposure])
        for (const code of invalid.get(entry?.path) ?? []) reject(code);
      checkQuestion(q, reject);
      checkReview(q, review?.value, reject);
    }
    if (rows.every(r => r.q)) {
      const counts = tally(rows.map(r => r.q.level));
      if (levels.some((level, i) => counts[level] !== [1, 3, 1][i])) dayIssue("LEVEL_MIX", counts);
    }
  }
  for (const collection of [items, reviews, exposures])
    for (const { value, path } of collection.values())
      if (!used.has(refOf(value))) fail(path, "ORPHAN_RECORD");

  const rows = days.flat().filter(row => row.q);
  result.practice = screen(rows, policy, b.practice_links, fail, warn, ledger.revisions());
  result.coverage = [0, 7].map(start => {
    const week = days.slice(start, start + 7);
    let blocked = false;
    const flag = (code, detail) => {
      blocked = true;
      fail(start ? "reserve" : "scheduled", code, detail);
    };
    const binary = [2, 4].map(s => balance(week, s, "yes_key", q => q.key === "Yes", flag));
    const advice = [1, 4].map(s => balance(week, s, "correct_advice", q => q.advice?.intended_correct, flag));
    return { ...coverage(days, start, blocked, invalidDays), binary, advice };
  });
  result.inventory = tally(b.items.map(q => q.review_status));
  result.preview = preview;
  result.eligible = !errors.length && b.first_date !== null;
  if (result.eligible) result.digest = digest({ contract: "V5.2B/1", batch: b, policy });
  return { result: freeze(result), batch: b };
}
