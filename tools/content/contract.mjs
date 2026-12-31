// Node-only. The v1 sandbox accepts a deliberately narrower dialect than an editorial import.
import { createHash } from "node:crypto";

export const skills = Object.freeze(["Numbers", "Reading", "Numbers", "Logic", "Rates"]);
export const levels = Object.freeze(["Foundation", "Core", "Stretch"]);
const enumeration = (...values) => ({ enum: values });
const integer = (maximum = 999999) => ({ type: "integer", minimum: 1, maximum });
const str = (pattern, maxLength = 80) => ({ type: "string", minLength: 1, maxLength, pattern });
const list = (items, maxItems, minItems = 0) => ({ type: "array", items, minItems, maxItems });
const record = (properties) => ({
  type: "object", properties, required: Object.keys(properties), additionalProperties: false,
});
const optional = (value) => ({ anyOf: [value, { type: "null" }] });
const text = str(String.raw`^(?!\s|[=+@-])(?!.*[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff<>])(?!.*\s$).+$`, 1200);
const id = str("^[A-Za-z][A-Za-z0-9_-]{0,63}$");
const sim = str("^SIM-[A-Z0-9-]{1,50}$");
const date = str("^[0-9]{4}-[0-9]{2}-[0-9]{2}$");
const slot = integer(5);
const ref = { root_id: sim, revision: integer() };
const result = enumeration("pass", "fail", "unknown");
const answer = str("^(?:[A-Za-z][A-Za-z0-9_-]{0,63}|0|[1-9][0-9]{0,5})$");
const skill = enumeration(...new Set(skills));
const item = record({
  ...ref, pool: enumeration("synthetic-daily"), slot, skill, level: enumeration(...levels),
  family_id: id, operation: id, decisive_condition: text, shortcut: text, template_id: id,
  exposure_group: id, prompt: text, passage: optional(text),
  response_type: enumeration("choice4", "binary", "integer"),
  options: list(record({ id, label: text }), 4), key: answer, unit: optional(text),
  normalization_version: enumeration("id-v1", "uint6-v1"), worked_solution: text,
  advice: optional(record({ option_id: id, explanation: text, intended_correct: { type: "boolean" } })),
  source_ref: sim, rights_status: enumeration("synthetic"), review_status: enumeration("reviewed", "hold", "draft", "withdrawn"),
});
const review = record({
  ...ref, author_role: id, independent_reviewer_ref: id, blind_answer: answer,
  independent_solution: text, counterexample_test: result, units_and_bounds_check: result,
  distractor_and_cue_check: result, provenance: sim, rights: enumeration("synthetic"),
  disposition: enumeration("accept", "hold", "reject"), review_date: date, unresolved_issues: list(text, 8),
});
const exposure = record({
  ...ref, relation: enumeration("clear", "method-only", "exact", "near-template", "unknown"),
  related_source_ids: list(sim, 16),
});
const practice = record({
  source_root_id: sim, source_revision: integer(), skill, changed_condition: text,
  practice_root_id: sim, practice_revision: integer(), solution: text,
  fallback: enumeration("labelled_review", "free_choice"),
});
const day = record({
  day_index: integer(14), proposed_date: optional(date), role: enumeration("scheduled", "reserve"),
  slots: list(record({ slot, ...ref }), 5),
});
export const schema = freeze({
  $schema: "https://json-schema.org/draft/2020-12/schema",
  ...record({
    schema_version: enumeration("witlap-synthetic/1"), batch_id: sim, batch_revision: integer(),
    source_revision: integer(), source_url: str("^synthetic://[a-z0-9-]{1,50}$"),
    language: enumeration("en-IN"), timezone: enumeration("Asia/Kolkata"), first_date: optional(date),
    days: list(day, 14), items: list(item, 70), reviews: list(review, 70),
    exposure_map: list(exposure, 70), practice_links: list(practice, 70),
  }),
});

export function freeze(value) {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

// Hash only validated JSON. Object insertion order is irrelevant. Array order is material.
export function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object")
    return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
  return JSON.stringify(value);
}
export const digest = (value) => createHash("sha256").update(canonical(value)).digest("hex");
export const refOf = (row) => row.root_id + "@" + row.revision;
export const normalizeUint = (input) =>
  typeof input === "string" && /^[0-9]{1,6}$/.test(input) ? String(Number(input)) : null;

export function validDate(s) {
  if (typeof s !== "string" || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(s)) return false;
  const t = Date.parse(s + "T00:00:00Z");
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s;
}
export function dateAt(first, offset) {
  if (!validDate(first)) return null;
  // Add calendar days to the date label. Never interpret the machine's local timezone.
  return new Date(Date.parse(first + "T00:00:00Z") + offset * 86400000).toISOString().slice(0, 10);
}

// Bounded, strict decoder. Count key tokens before parsing so duplicate JSON members
// (including escaped spellings of the same key) cannot silently win by position.
export function decode(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length > 2_000_000) throw Error("INPUT_SIZE_OR_TYPE");
  let source;
  try { source = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { throw Error("INVALID_UTF8"); }
  let depth = 0, keys = 0;
  for (const [token] of source.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}\[\]]/gu)) {
    if (token[0] === '"') {
      if (token.endsWith(":")) keys++;
    } else if ((depth += "{[".includes(token) ? 1 : -1) > 14) throw Error("TOO_DEEP");
  }
  let parsed;
  try {
    parsed = JSON.parse(source, function (_, value, context) {
      if (value && typeof value === "object" && !Array.isArray(value)) keys -= Object.keys(value).length;
      // Avoid rounded fractional or exponential revisions in JS.
      if (typeof value === "number" && !/^[1-9][0-9]{0,5}$/.test(context.source)) throw Error();
      if (typeof value === "string" && !value.isWellFormed()) throw Error();
      return value;
    });
  } catch { throw Error("INVALID_JSON_OR_SCALAR"); }
  if (keys !== 0) throw Error("DUPLICATE_JSON_FIELD");
  return parsed;
}

// Implements just the fixed vocabulary above. No schema or executable expressions from input.
export function shape(value, spec, path, fail) {
  const bad = () => fail(path, "FIELD");
  if (spec.enum) return spec.enum.includes(value) || bad();
  if (spec.anyOf) return value === null || shape(value, spec.anyOf[0], path, fail);
  if (spec.type === "array") {
    if (!Array.isArray(value) || value.length < spec.minItems || value.length > spec.maxItems) return bad();
    value.forEach((v, i) => shape(v, spec.items, path + "[" + i + "]", fail));
  } else if (spec.type === "object") {
    if (!value || typeof value !== "object" || Array.isArray(value)) return bad();
    if (Object.keys(value).some(k => !Object.hasOwn(spec.properties, k))) fail(path, "UNEXPECTED_FIELD");
    for (const key of spec.required) {
      if (!Object.hasOwn(value, key)) fail(path + "." + key, "MISSING_FIELD");
      else shape(value[key], spec.properties[key], path + "." + key, fail);
    }
  } else if (spec.type === "integer") {
    if (!Number.isSafeInteger(value) || value < spec.minimum || value > spec.maximum) bad();
  } else if (spec.type === "string") {
    if (typeof value !== "string" || value.length > spec.maxLength ||
        !new RegExp(spec.pattern, "u").test(value) || value !== value.normalize("NFC")) bad();
  } else if (typeof value !== spec.type) bad();
}

export function parseBatch(bytes) {
  let batch;
  const errors = [];
  const fail = (path, code) => { if (errors.length < 200) errors.push({ path, code }); };
  try { batch = decode(bytes); }
  catch (error) { fail("$", error.message); return { errors }; }
  shape(batch, schema, "$", fail);
  return errors.length ? { errors } : { batch: freeze(batch), errors };
}

export const fold = (s) => s.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();

export function checkQuestion(q, fail) {
  const i = q.slot - 1;
  const format = ["choice4", "binary", "integer", "binary", "integer"][i];
  const keyed = q.options.some(o => o.id === q.key);
  if (q.skill !== skills[i] || q.response_type !== format) fail("SLOT_FORMAT");
  if ((q.passage !== null) !== (i === 1)) fail("PASSAGE");
  if (q.options.length !== [4, 2, 0, 2, 0][i]) fail("OPTION_COUNT");
  for (const field of ["id", "label"])
    if (new Set(q.options.map(o => fold(o[field]))).size !== q.options.length) fail("DUPLICATE_OPTION");
  if (format === "binary" && !["Yes", "No"].every(s => q.options.some(o => o.id === s && o.label === s)))
    fail("BINARY");
  if (format === "integer") {
    if (normalizeUint(q.key) !== q.key || q.normalization_version !== "uint6-v1" || !q.unit) fail("NUMERIC_KEY_OR_UNIT");
  } else if (!keyed || q.normalization_version !== "id-v1") fail("CHOICE_KEY");
  if (Boolean(q.advice) !== (i === 0 || i === 3)) fail("ADVICE_SLOT");
  if (q.advice && (!q.options.some(o => o.id === q.advice.option_id) ||
      q.advice.intended_correct !== (q.key === q.advice.option_id))) fail("ADVICE_KEY");
  if (q.review_status !== "reviewed") fail("NOT_REVIEWED");
}

export function checkReview(q, r, fail) {
  if (!r || refOf(q) !== refOf(r)) return fail("MISSING_REVIEW");
  if (fold(r.author_role) === fold(r.independent_reviewer_ref) || r.blind_answer !== q.key ||
      r.disposition !== "accept" || r.unresolved_issues.length || r.counterexample_test !== "pass" ||
      r.units_and_bounds_check !== "pass" || r.distractor_and_cue_check !== "pass" ||
      r.provenance !== q.source_ref || !validDate(r.review_date)) fail("REVIEW_HOLD");
}
