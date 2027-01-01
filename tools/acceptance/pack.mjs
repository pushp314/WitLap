// Generate a credential-free, offline test kit from an already built private candidate.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { build } from "esbuild";
import { dayPacket, workshop } from "../content/week.mjs";
const sha = (b) => createHash("sha256").update(b).digest("hex");
const [out, contract] = process.argv.slice(2);
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const head = git("rev-parse", "HEAD");
if (
  git(
    "status",
    "--porcelain",
    "--",
    "src",
    "public",
    "worker",
    "tools/content",
    "tools/build-v5.mjs",
  )
)
  throw Error("uncommitted candidate");
const root = path.resolve(out);
if (root.startsWith(process.cwd() + "/"))
  throw Error("Use a fresh external output folder");
fs.mkdirSync(root);
const write = (n, b) => {
  const p = path.join(root, n);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, b);
};
const json = (n, o) => write(n, JSON.stringify(o, null, 2) + "\n");
const source = fs.readFileSync(contract);
if (
  sha(source) !==
  "448c8a5c6f8bc17b84867701be012802bd80e4003a51a30281a2fbd3901de2b9"
)
  throw Error("unknown fixture");
const { cases, date } = JSON.parse(source);
json(
  "inputs/cases.json",
  cases.map(({ id, actions, initial, forbidden_writes }) => ({
    id,
    actions,
    initial,
    forbidden_writes,
  })),
);
json(
  "review/expected.json",
  Object.fromEntries(cases.map((x) => [x.id, x.expected])),
);
const packet = dayPacket(workshop(date));
const replacement = structuredClone(packet);
replacement.cards[0].key = "D";
replacement.cards[0].version = 2;
replacement.cards[0].why = "Deliberately substituted offline test key.";
replacement.release = sha(JSON.stringify(replacement.cards));
json("inputs/day.json", packet);
json("inputs/replacement.json", replacement);
json("inputs/tomorrow.json", dayPacket(workshop(date), 1));
const worker = fs.readFileSync(".wrangler/v5/stage.mjs");
if (worker.length > 115000 || worker.includes("sb_secret_"))
  throw Error("unexpected payload");
if (
  head.startsWith("b67fc13") &&
  sha(worker) !==
    "3dfcbb08449089e098abf941d35e7400bb61e06736c891d1725629bf376d66f9"
)
  throw Error("RC1 mismatch");
write("candidate.mjs", worker);
const bundle = async (contents, platform) =>
  (
    await build({
      stdin: { contents, resolveDir: process.cwd(), loader: "ts" },
      bundle: true,
      format: "esm",
      target: "es2022",
      platform,
      minify: false,
      write: false,
    })
  ).outputFiles[0].text;
write(
  "probe.mjs",
  await bundle(
    'export * from "./src/v5/model.ts";export * from "./src/v5/store.ts";export * from "./src/v5/journey.ts";export * from "./src/rc/sync.ts";',
    "browser",
  ),
);
write(
  "intake.mjs",
  await bundle(
    'export * from "./tools/content/synthetic.mjs";export * from "./tools/content/sandbox.mjs";',
    "node",
  ),
);
for (const n of [
  "mark.svg",
  "pip.webp",
  "reader.webp",
  "winner.webp",
  "icon-180.png",
  "icon-192.png",
  "icon-512.png",
  ...fs
    .readdirSync("dist/assets")
    .filter((x) => x.endsWith(".woff2"))
    .map((x) => "assets/" + x),
])
  write("shell/" + n, fs.readFileSync("dist/" + n));
for (const n of [
  "serve.mjs",
  "schedule.mjs",
  "observe.py",
  "README.md",
  "check.py",
])
  write(n, fs.readFileSync("tools/acceptance/" + n));
// Compare exact bytes. A path allowlist on its own would hide new V4 edits.
for (const [file, before, after] of [
  [
    "src/config.ts",
    "https://witlap.pusprajsharma314.workers.dev",
    "https://witlap.tech",
  ],
  ["public/.assetsignore", ".env.*\n", ".env.*\n.witlap-build.json\n"],
]) {
  const read = (ref) =>
    execFileSync("git", ["show", ref + ":" + file], { encoding: "utf8" });
  const base = read("d9fab2a");
  if (!base.includes(before) || read(head) !== base.replace(before, after))
    throw Error("Unreviewed stable asset change: " + file);
}
json("identity.json", {
  stableEditsVerified: true,
  commit: head,
  worker_sha256: sha(worker),
  fixture_sha256: sha(source),
  release: { [packet.release]: "TEST-A@1", [replacement.release]: "TEST-A@2" },
  frozenV4Delta: git(
    "diff",
    "--name-only",
    "d9fab2a",
    "HEAD",
    "--",
    "src",
    "public",
    "index.html",
    "worker/index.ts",
  )
    .split("\n")
    .filter((x) => x && !/^src\/(v5|rc|think)\//.test(x)),
  profile: "synthetic guest",
  date,
});
