import { fold, refOf, skills } from "./contract.mjs";

// Trusted inputs are outside the submitted manifest. The synthetic catalog represents
// exclusion categories, not an extract of the bank or a claim of complete editorial coverage.
export const sources = Object.freeze([
  "legacy", "pilot", "hold", "assessment", "sealed", "pip", "practice",
  "demo", "media", "workbook", "upcoming", "reserve", "withdrawn",
]);

function tokens(s) {
  return fold(s).replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
}
function signature(q) {
  const literal = tokens((q.passage ?? "") + " " + q.prompt);
  const skeleton = literal.replace(/\p{N}+/gu, "#");
  return {
    literal, skeleton, words: new Set(skeleton.split(" ")),
    template: fold(q.template_id), group: fold(q.exposure_group),
  };
}
function collision(a, b) {
  if (a.literal === b.literal) return "DUPLICATE_TEXT";
  if (a.skeleton === b.skeleton || a.template === b.template) return "NEAR_TEMPLATE";
  if (a.group === b.group) return "SHARED_EXPOSURE_GROUP";
  // Conservative editorial hold for long paraphrases, never a semantic guarantee.
  if (Math.min(a.words.size, b.words.size) >= 8) {
    let shared = 0;
    for (const word of a.words) if (b.words.has(word)) shared++;
    if (2 * shared >= 0.85 * (a.words.size + b.words.size)) return "SIMILAR_WORDING";
  }
  return null;
}

export function screen(rows, policy, links, fail, warn, history) {
  const blocked = policy.exclusions.map(q => ({ ...q, sig: signature(q) }));
  const old = history.map(q => ({ ...q, sig: signature(q) }));
  const candidates = rows.map(row => ({ ...row, sig: signature(row.q) }));
  const practices = policy.practice.map(p => ({ ...p, sig: signature(p) }));
  const related = (q, sig, other) =>
    q.root_id === other.root_id || q.source_ref === other.root_id || collision(sig, other.sig);
  const prior = new Map();
  for (const [day, families] of policy.previous_days.entries())
    for (const family of families) prior.set(fold(family), day - 3);
  for (const [i, row] of candidates.entries()) {
    const { q, sig, path, day, exposure: e, reject } = row;
    if (!sig.literal) reject("MISSING_TEXT");
    if (!e || !["clear", "method-only"].includes(e.relation) ||
        (e.relation === "clear") !== (e.related_source_ids.length === 0) ||
        e.related_source_ids.some(id => id === q.root_id ||
          !policy.instructions.some(x => x.root_id === id && x.operation === q.operation))) reject("EXPOSURE_UNCLEARED");
    if (old.some(x => x.root_id !== q.root_id && related(q, sig, x))) reject("HISTORICAL_ALIAS");
    if (blocked.some(x => related(q, sig, x))) reject("PROTECTED_SOURCE");
    if (practices.some(x => related(q, sig, x))) reject("PRACTICE_COLLISION");
    const family = fold(q.family_id);
    if (day - prior.get(family) <= 3) reject("FAMILY_RECENCY");
    prior.set(family, day);
    for (const other of candidates.slice(0, i)) {
      const code = collision(sig, other.sig);
      if (code) {
        reject(code, other.path);
        other.reject(code, path);
      }
    }
  }

  // Practice stays optional. Never infer suitability from a shared skill title alone.
  const matched = new Set(), seen = new Set();
  for (const [i, link] of links.entries()) {
    const path = "practice_links[" + i + "]";
    const source = candidates.find(r => r.q.root_id === link.source_root_id &&
      r.q.revision === link.source_revision);
    const target = practices.find(p => p.root_id === link.practice_root_id &&
      p.revision === link.practice_revision);
    if (!source || !target || seen.has(link.source_root_id) || !target.reviewed ||
        source.q.skill !== link.skill || target.skill !== link.skill ||
        target.operation !== source.q.operation || link.changed_condition !== target.decisive_condition ||
        fold(link.changed_condition) === fold(source.q.decisive_condition) ||
        link.solution !== target.solution || blocked.some(x => related(target, target.sig, x)) ||
        old.some(x => related(target, target.sig, x)) ||
        candidates.some(r => related(target, target.sig, { ...r.q, sig: r.sig }))) {
      fail(path, "UNSAFE_PRACTICE");
    } else if (!source.issues.length) {
      matched.add(refOf(source.q));
    }
    seen.add(link.source_root_id);
  }
  const missing = [...new Set(skills.filter(skill =>
    !rows.some(r => r.q.skill === skill && matched.has(refOf(r.q)))))];
  if (missing.length) warn("PRACTICE_GAP", missing);
  return { matched: matched.size, unmatched: rows.length - matched.size, missing_skills: missing };
}
