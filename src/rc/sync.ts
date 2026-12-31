import { validate, type Profile, type Lap, skills } from "../v5/model.ts";
import { evaluate, choose, type Evidence } from "../v5/journey.ts";
function check(v: unknown): asserts v {
  if (!v) throw Error("Incompatible progress");
}
function fields(v: object, keys: string) {
  check(
    v &&
      Object.keys(v).every(
        (k) =>
          keys.split(" ").includes(k) && !Object.hasOwn(Object.prototype, k),
      ),
  );
}
const stable = (v: any): string =>
  Array.isArray(v)
    ? "[" + v.map(stable).join(",") + "]"
    : v && typeof v === "object"
      ? "{" +
        Object.keys(v)
          .sort()
          .map((k) => JSON.stringify(k) + ":" + stable(v[k]))
          .join(",") +
        "}"
      : JSON.stringify(v);
function same(a: unknown, b: unknown) {
  return stable(a) === stable(b);
}
export function verify(p: Profile) {
  check(new TextEncoder().encode(JSON.stringify(p)).length <= 1048576);
  fields(
    p,
    "schema revision history focus active practice memory guided studying lessons",
  );
  validate(p);
  for (const l of [...p.history, ...(p.active ? [p.active] : [])]) {
    fields(l, "packet phase lines locked reread help");
    for (const a of l.lines) fields(a, "first final help reread");
  }
  for (const f of p.focus) {
    fields(f, "day a b");
    fields(f.a, "hit extra");
    fields(f.b, "hit extra");
  }
  for (const [k, t] of Object.entries(p.practice)) {
    check(!Object.hasOwn(Object.prototype, k));
    fields(t, "assisted correct");
  }
  for (const m of Object.values(p.memory))
    fields(m, "guided help correct revealed");
  if (p.studying) fields(p.studying, "id hidden help");
  return p;
}
export function sameSnapshot(ack: Profile, submitted: Profile) {
  return same(verify(ack), submitted);
}
function prefix(a: Lap, b: Lap) {
  check(
    same(a.packet, b.packet) && a.lines.every((x, i) => same(x, b.lines[i])),
  );
  const n = a.lines.length;
  if (a.locked) check(a.locked === (b.lines[n]?.first ?? b.locked));
  if (a.help) check(b.lines[n]?.help ?? b.help);
  if (a.reread) check(b.lines[n]?.reread ?? b.reread);
}
function combine(a: Lap, b: Lap) {
  const rank = (l: Lap) =>
    l.lines.length * 10 +
    { review: 0, read: 1, ask: 2, advice: 3, done: 4 }[l.phase];
  if (rank(a) > rank(b)) return combine(b, a);
  if (rank(a) === rank(b)) check(same(a, b));
  prefix(a, b);
  return b;
}
export function merge(device: Profile, remote: Profile) {
  const out = structuredClone(verify(device)),
    r = structuredClone(verify(remote));
  for (const h of r.history) {
    const prior = out.history.find((x) => x.packet.date === h.packet.date);
    if (prior) check(same(prior, h));
    else out.history.push(h);
  }
  out.history.sort((a, b) => b.packet.date.localeCompare(a.packet.date));
  const pending = [out.active, r.active].filter((x): x is Lap => !!x);
  out.active = null;
  for (const l of pending) {
    const done = out.history.find((h) => h.packet.date === l.packet.date);
    if (done) prefix(l, done);
    else out.active = out.active ? combine(out.active, l) : l;
  }
  for (const f of r.focus) {
    const prior = out.focus.find((x) => x.day === f.day);
    if (prior) check(same(prior, f));
    else out.focus.push(f);
  }
  out.focus.sort((a, b) => b.day - a.day);
  for (const [k, m] of Object.entries(r.memory)) {
    if (out.memory[k]) check(same(out.memory[k], m));
    else out.memory[k] = m;
  }
  for (const [k, m] of Object.entries(r.practice)) {
    const prev = out.practice[k];
    if (!prev) {
      out.practice[k] = m;
      continue;
    }
    if (m.correct !== null && prev.correct !== null) check(same(prev, m));
    else if (m.correct === null && prev.correct === null)
      prev.assisted ||= m.assisted;
    else {
      const complete = prev.correct === null ? m : prev,
        partial = prev.correct === null ? prev : m;
      check(!partial.assisted || complete.assisted);
      out.practice[k] = complete;
    }
  }
  if (r.lessons) {
    out.lessons ??= {};
    for (const [id, m] of Object.entries(r.lessons)) {
      if (out.lessons[id]) check(m === out.lessons[id]);
      else out.lessons[id] = m;
    }
  }
  out.guided ||= r.guided;
  if (r.studying && !out.memory[r.studying.id]) {
    if (out.studying) check(same(out.studying, r.studying));
    else out.studying = r.studying;
  }
  if (out.studying && out.memory[out.studying.id]) delete out.studying;
  return verify(out);
}
// Snapshots carry method, not certified freshness or family identity. Treat this as
// descriptive practice support only. Never feed the assessment or level writer.
export function trends(p: Profile) {
  const used = new Set<string>(),
    rows: Evidence[] = [];
  for (const [visit, l] of p.history.slice().reverse().entries()) {
    l.lines.forEach((line, i) => {
      const c = l.packet.cards[i],
        key = c.prompt
          .normalize("NFKC")
          .toLowerCase()
          .replace(/[\p{N}\s\p{P}]+/gu, " ");
      const keys = ["id:" + c.id, "text:" + key, "method:" + c.method];
      const fresh = keys.every((x) => !used.has(x));
      keys.forEach((x) => used.add(x));
      rows.push({
        skill: c.skill,
        visit,
        family: c.method,
        core: c.level === "Core",
        fresh,
        assisted: line.reread || line.help,
        ok: line.first === c.key,
        first:
          line.first === "Yes" || line.first === "No" ? line.first : "number",
      });
    });
  }
  return [...new Set(skills)].map((skill) => {
    const evidence = evaluate(rows, skill);
    return { skill, ...evidence, drill: choose(p, skill, evidence.offer) };
  });
}
