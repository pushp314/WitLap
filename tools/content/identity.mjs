import { digest, freeze, refOf } from "./contract.mjs";

// Private, append-only in-memory identities. This is not a store or an approval authority.
const lineage = q => [q.pool, q.slot, q.skill, q.operation, q.family_id, q.template_id, q.exposure_group];
export function history() {
  const items = new Map(), batches = new Map(), current = new Map(), batchHeads = new Map();
  const batchRef = b => b.batch_id + "@" + b.batch_revision;

  function check(batch, fail) {
    const recorded = batches.get(batchRef(batch));
    if (recorded && recorded !== digest(batch)) fail("$", "BATCH_REVISION_CONFLICT");
    const last = batchHeads.get(batch.batch_id) ?? 0;
    if (!recorded && batch.batch_revision !== last + 1) fail("$", "BATCH_REVISION_GAP");
    if (batch.batch_revision < last) fail("$", "STALE_BATCH");
    for (const [i, q] of batch.items.entries()) {
      const path = "items[" + i + "]", pinned = items.get(refOf(q));
      const latest = current.get(q.root_id);
      if (pinned && digest(pinned) !== digest(q)) fail(path, "ITEM_REVISION_CONFLICT");
      if (!pinned && q.revision !== (latest?.revision ?? 0) + 1) fail(path, "ITEM_REVISION_GAP");
      if (latest && q.revision < latest.revision) fail(path, "STALE_ITEM");
      if (latest && digest(lineage(q)) !== digest(lineage(latest))) fail(path, "ROOT_REASSIGNED");
    }
  }

  return Object.freeze({
    check,
    // Called only inside the sandbox after whole-batch validation. Never retain mutable inputs.
    remember(batch) {
      const snapshot = freeze(structuredClone(batch));
      check(snapshot, (_, code) => { throw Error(code); });
      const seen = new Set();
      for (const q of snapshot.items) {
        if (seen.has(q.root_id)) throw Error("DUPLICATE_ROOT");
        seen.add(q.root_id);
      }
      for (const q of snapshot.items) {
        if (!items.has(refOf(q))) items.set(refOf(q), q);
        current.set(q.root_id, q);
      }
      batches.set(batchRef(snapshot), digest(snapshot));
      batchHeads.set(snapshot.batch_id, snapshot.batch_revision);
    },
    revisions: () => [...items.values()],
    at: (root, revision) => items.get(refOf({ root_id: root, revision })) ?? null,
  });
}
