// Offline triage only. Trusted provenance, decisions and prior revisions are separate inputs.
import {
  schema,
  shape,
  decode,
  freeze,
  digest,
  checkQuestion,
  checkReview,
  refOf,
} from "./content/contract.mjs";
import { screen, sources } from "./content/protection.mjs";
import { history } from "./content/identity.mjs";
const props = schema.properties;
const fields = {
  question: structuredClone(props.items.items),
  review: structuredClone(props.reviews.items),
  exposure: structuredClone(props.exposure_map.items),
};
for (const [key, obj] of Object.entries(fields)) {
  const p = obj.properties;
  p.root_id.pattern = "^[A-Z][A-Z0-9-]{1,54}$";
  if (key === "question") {
    p.pool.enum = ["daily", "practice"];
    p.source_ref = p.root_id;
    p.rights_status.enum = ["licensed", "original", "synthetic"];
  }
  if (key === "review") {
    p.provenance = p.root_id;
    p.rights.enum = ["licensed", "original", "synthetic"];
  }
  if (key === "exposure") p.related_source_ids.items = p.root_id;
}
export const bulkContract = freeze({
  type: "array",
  minItems: 1,
  maxItems: 400,
  items: {
    type: "object",
    required: Object.keys(fields),
    properties: fields,
    additionalProperties: false,
  },
});
export function inspect(
  bytes,
  policy,
  approved = new Set(),
  ledger = history(),
) {
  const batch = decode(bytes);
  shape(batch, bulkContract, "items", (path, reason) => {
    throw Error(path + " " + reason);
  });
  const issues = new Map(),
    hold = (i, k) => {
      if (!issues.has(i)) issues.set(i, new Set());
      issues.get(i).add(k);
    };
  const ready =
    policy &&
    sources.every((x) => policy.exclusions.some((e) => e.pool === x)) &&
    policy.previous_days.length === 3 &&
    policy.complete === true;
  let daily = 0;
  const seen = new Map();
  const rows = batch.map(({ question: q, review: r, exposure: e }, i) => {
    const reject = (code) => hold(i, code);
    checkQuestion(q, reject);
    checkReview(q, r, reject);
    if (!ready) reject("INCOMPLETE_EXCLUSIONS");
    if (!approved.has(digest(batch[i]))) reject("MISSING_INDEPENDENT_GRANT");
    if (
      q.rights_status !== r.rights ||
      [q.root_id, q.source_ref].some((x) =>
        /^(D5-06|D3-16|D2-43|PS01|PILOT|ASSESS)(?:-|$)/.test(x),
      )
    )
      reject("PROTECTED_OR_RIGHTS");
    if (refOf(q) !== refOf(e)) reject("WRONG_EXPOSURE");
    if (
      (q.options.length && q.unit !== null) ||
      q.unit?.length > 48 ||
      q.options.some((x) => x.label.length > 120)
    )
      reject("FORMAT");
    if (seen.has(q.root_id)) {
      reject("DUPLICATE_ROOT");
      hold(seen.get(q.root_id), "DUPLICATE_ROOT");
    }
    seen.set(q.root_id, i);
    ledger.check(
      { items: [q], batch_id: "RC-" + digest(batch[i]), batch_revision: 1 },
      (_, code) => reject(code),
    );
    const day = q.pool === "daily" ? Math.floor(daily++ / 5) : 1000 + i;
    if (q.pool === "daily" && (daily > 300 || q.slot !== 1 + ((daily - 1) % 5)))
      reject("DAY_SLOT");
    if (q.pool === "practice" && i + 1 - daily > 100) reject("PRACTICE_CAP");
    return { q, exposure: e, path: String(i), reject, day, issues: [], i };
  });
  if (ready)
    screen(
      rows,
      policy,
      [],
      () => {
        throw Error("unsafe");
      },
      () => {},
      ledger.revisions(),
    );
  const buckets = {},
    dailyRows = rows.filter((x) => x.q.pool === "daily"),
    dates = [];
  for (let d = 0; d < 60; d++) {
    const slots = dailyRows.slice(d * 5, d * 5 + 5);
    const gaps = [1, 2, 3, 4, 5].filter(
      (n) => !slots[n - 1] || issues.has(slots[n - 1].i),
    );
    dates.push({
      day: d + 1,
      gaps,
      refs: gaps.length ? [] : slots.map((x) => refOf(x.q)),
    });
  }
  const allowed = rows.filter((x) => !issues.has(x.i));
  for (const { q } of allowed) {
    const k = [q.pool, q.skill, q.level].join("/");
    buckets[k] = (buckets[k] || 0) + 1;
  }
  const practice = allowed.filter((x) => x.q.pool === "practice").length;
  return freeze({
    hash: digest(batch),
    publishable: false,
    counts: buckets,
    days: dates,
    completeDays: dates.filter((x) => !x.gaps.length).length,
    shortage: {
      daily: 300 - allowed.length + practice,
      practice: 100 - practice,
    },
    quarantine: [...issues].map(([i, reasons]) => ({
      index: i,
      ref: refOf(rows[i].q),
      reasons: [...reasons],
    })),
  });
}
