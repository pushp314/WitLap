// Artificial tokens only. Never package these data with player assets.
import { dateAt, skills, levels } from "./contract.mjs";
import { sources } from "./protection.mjs";

export const encode = (value) => new TextEncoder().encode(JSON.stringify(value));
const serial = i => String.fromCharCode(65 + Math.floor(i / 26), 65 + i % 26);
const coordinates = q => ({ root_id: q.root_id, revision: q.revision });

export function syntheticBatch(first = "2040-02-24") {
  const batch = {
    schema_version: "witlap-synthetic/1", batch_id: "SIM-BATCH", batch_revision: 1,
    source_revision: 1, source_url: "synthetic://fixture", language: "en-IN",
    timezone: "Asia/Kolkata", first_date: first,
    days: [], items: [], reviews: [], exposure_map: [], practice_links: [],
  };
  const practiced = new Set();
  for (let day = 0; day < 14; ++day) {
    const slots = [];
    batch.days.push({
      day_index: day + 1, proposed_date: dateAt(first, day),
      role: day < 7 ? "scheduled" : "reserve", slots,
    });
    for (const [i, skill] of skills.entries()) {
      const n = 5 * day + i, name = serial(n), ids = [
        ["A", "B", "C", "D"], ["Yes", "No"], [], ["Yes", "No"], [],
      ][i];
      const positions = ["03121032031201", "10011010110010", "", "11001000101011", ""];
      const index = Number(positions[i][day]);
      const key = ids.length ? ids[index] : String(i === 2 ? 37 + day : 40 + day);
      const good = (i === 0 ? "01001101011010" : "11010011001010")[day] === "1";
      const q = {
        root_id: "SIM-Q-" + name, revision: 1, pool: "synthetic-daily", slot: i + 1,
        skill, level: levels[[0, 1, 1, 1, 2][(day + i) % 5]],
        family_id: "F" + serial(n % 25), operation: "op" + name,
        decisive_condition: "condition " + name, shortcut: "trap " + name,
        template_id: "T" + name, exposure_group: "E" + name,
        prompt: "Synthetic " + name + " probe" + name,
        passage: i === 1 ? "Passage " + name : null,
        response_type: ["choice4", "binary", "integer", "binary", "integer"][i],
        options: ids.map(id => ({ id, label: id })), key,
        unit: i === 2 ? "tokens" : i === 4 ? "km/h" : null,
        normalization_version: ids.length ? "id-v1" : "uint6-v1",
        worked_solution: "Synthetic derivation " + name,
        advice: i === 0 || i === 3 ? {
          option_id: good ? key : ids[(index + 1) % ids.length],
          intended_correct: good, explanation: "Scripted probe " + name,
        } : null,
        source_ref: "SIM-AUTHORED-" + name, rights_status: "synthetic", review_status: "reviewed",
      };
      batch.items.push(q);
      slots.push({ slot: i + 1, ...coordinates(q) });
      batch.reviews.push({
        ...coordinates(q), author_role: "Writer", independent_reviewer_ref: "Checker",
        blind_answer: q.key, independent_solution: "Second derivation " + name,
        counterexample_test: "pass", units_and_bounds_check: "pass", distractor_and_cue_check: "pass",
        provenance: q.source_ref, rights: "synthetic", disposition: "accept",
        review_date: "2039-12-30", unresolved_issues: [],
      });
      batch.exposure_map.push({ ...coordinates(q), relation: "clear", related_source_ids: [] });
      if (!practiced.has(skill)) {
        practiced.add(skill);
        batch.practice_links.push({
          source_root_id: q.root_id, source_revision: 1, skill, changed_condition: "alternative " + name,
          practice_root_id: "SIM-P-" + name, practice_revision: 1, solution: "Practice " + name,
          fallback: "free_choice",
        });
      }
    }
  }
  return batch;
}


// A separate fixture, never derived from submitted bytes. Supply three prior IST days,
// oldest first, including empty days at a cold start.
export function syntheticPolicy() {
  const b = syntheticBatch();
  return {
    revision: "SIM-REGISTRY-1", previous_days: [[], [], []],
    instructions: [{ root_id: "SIM-LESSON", operation: "opAC" }],
    exclusions: sources.map((pool, i) => ({
      root_id: "SIM-BLOCK-" + serial(i), pool, template_id: "BlockedT" + serial(i),
      exposure_group: "BlockedE" + serial(i), prompt: "Protected example " + serial(i),
    })),
    practice: b.practice_links.map((link, i) => ({
      root_id: link.practice_root_id, revision: link.practice_revision, skill: link.skill,
      decisive_condition: link.changed_condition, solution: link.solution, reviewed: true,
      operation: b.items.find(q => q.root_id === link.source_root_id).operation,
      prompt: "Practice token " + serial(i), template_id: "PracticeT" + serial(i),
      exposure_group: "PracticeE" + serial(i),
    })),
  };
}
