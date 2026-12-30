import { freeze } from "./contract.mjs";
import { history } from "./identity.mjs";
import { inspect } from "./inspect.mjs";
import { sources } from "./protection.mjs";
import { syntheticPolicy } from "./synthetic.mjs";

// The policy is supplied by the test harness, never read from a submitted batch.
// A new exclusion snapshot starts a fresh approval scope, preserving pinned revisions.
function policySnapshot(input) {
  const p = structuredClone(input);
  if (!p || typeof p.revision !== "string" || !/^SIM-[A-Z0-9-]+$/.test(p.revision) ||
      !Array.isArray(p.previous_days) || p.previous_days.length !== 3 ||
      p.previous_days.some(day => !Array.isArray(day) || day.some(f => typeof f !== "string" || !f)) ||
      !Array.isArray(p.exclusions) || !sources.every(pool => p.exclusions.some(q => q?.pool === pool)) ||
      !Array.isArray(p.instructions) || p.instructions.some(x => !x?.operation || !x.root_id ||
        p.exclusions.some(y => y.root_id === x.root_id)) ||
      !Array.isArray(p.practice) || new Set(p.practice.map(q => q.root_id)).size !== p.practice.length ||
      [...p.exclusions, ...p.practice].some(q => !q || ["root_id", "prompt", "template_id", "exposure_group"]
        .some(k => typeof q[k] !== "string" || !q[k].trim()))) throw Error("INCOMPLETE_POLICY");
  return freeze(p);
}

// One volatile approval slot for a single synthetic 7+7 plan. A digest is NOT a credential.
// No role is parsed from JSON. This models transitions, not founder identity or durable auth.
export function createSandbox(initial = syntheticPolicy()) {
  const versions = history(), withdrawn = new Set(), events = [];
  let active = null, policy = policySnapshot(initial);
  const review = bytes => inspect(bytes, policy, versions);
  const log = (action, hash) => events.push({ order: events.length + 1, action, digest: hash });
  const preview = bytes => review(bytes).result;
  const verify = bytes => {
    const r = preview(bytes);
    return Boolean(r.eligible && active === r.digest && !withdrawn.has(r.digest));
  };
  return Object.freeze({
    preview, verify, pinned: versions.at,
    events: () => freeze(structuredClone(events)),
    simulateApproval(bytes, expectedDigest) {
      const { result, batch } = review(bytes);
      if (!result.eligible) throw Error("INELIGIBLE");
      if (result.digest !== expectedDigest) throw Error("PREVIEW_CHANGED");
      if (withdrawn.has(expectedDigest)) throw Error("WITHDRAWN");
      if (active === expectedDigest) return "unchanged";
      if (active) throw Error("WITHDRAW_FIRST");
      versions.remember(batch);
      active = expectedDigest;
      log("simulated-approval", active);
      return "simulated";
    },
    withdraw(expectedDigest) {
      if (!active || active !== expectedDigest) throw Error("STALE_WITHDRAWAL");
      withdrawn.add(active);
      log("withdrawn", active);
      active = null;
    },
    replacePolicy(next) {
      const pending = policySnapshot(next);
      if (pending.revision === policy.revision) throw Error("POLICY_REVISION_REQUIRED");
      if (active) {
        withdrawn.add(active);
        log("policy-invalidated", active);
        active = null;
      }
      policy = pending;
    },
  });
}
