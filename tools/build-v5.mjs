import { execFileSync } from "node:child_process";
import { deflateRawSync } from "node:zlib";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { build, transform } from "esbuild";

const dir = ".wrangler/v5";
fs.mkdirSync(dir, { recursive: true });
const source = (name) => fs.readFileSync("src/v5/" + name, "utf8");

// Guarded trim of unused @supabase/auth-js sub-modules (server admin APIs except
// signOut(), WebAuthn passkeys, and Ethereum SIWE). Fails closed on version drift.
const authJsPkg = JSON.parse(
  fs.readFileSync("node_modules/@supabase/auth-js/package.json", "utf8"),
);
if (authJsPkg.version !== "2.121.0") {
  throw Error(
    `Re-audit build-v5 auth-js trim plugin for version ${authJsPkg.version} (pinned to 2.121.0)`,
  );
}
const authTrimPlugin = {
  name: "witlap-auth-trim",
  setup(b) {
    b.onLoad(
      { filter: /@supabase\/auth-js\/dist\/module\/GoTrueAdminApi\.js$/ },
      () => ({
        contents: `
import { _request } from './lib/fetch';
import { resolveFetch } from './lib/helpers';
import { SIGN_OUT_SCOPES } from './lib/types';
import { isAuthError } from './lib/errors';
export default class GoTrueAdminApi {
  constructor({ url = '', headers = {}, fetch, experimental }) {
    this.url = url;
    this.headers = headers;
    this.fetch = resolveFetch(fetch);
    this.experimental = experimental ?? {};
  }
  async signOut(jwt, scope = SIGN_OUT_SCOPES[0]) {
    if (SIGN_OUT_SCOPES.indexOf(scope) < 0)
      throw new Error('@supabase/auth-js: invalid signOut scope');
    try {
      await _request(this.fetch, 'POST', \`\${this.url}/logout?scope=\${scope}\`, {
        headers: this.headers, jwt, noResolveJson: true,
      });
      return { data: null, error: null };
    } catch (error) {
      if (isAuthError(error)) return { data: null, error };
      throw error;
    }
  }
}`,
        loader: "js",
      }),
    );
    b.onLoad(
      { filter: /@supabase\/auth-js\/dist\/module\/lib\/webauthn\.js$/ },
      () => ({
        contents: `
const off = () => { throw new Error('WebAuthn unavailable in this build'); };
export class WebAuthnApi {}
export const createCredential = off, deserializeCredentialCreationOptions = off,
  deserializeCredentialRequestOptions = off, getCredential = off,
  serializeCredentialCreationResponse = off, serializeCredentialRequestResponse = off,
  browserSupportsWebAuthn = () => false, webAuthnAbortService = { cancel() {} };`,
        loader: "js",
      }),
    );
    b.onLoad(
      { filter: /@supabase\/auth-js\/dist\/module\/lib\/web3\/ethereum\.js$/ },
      () => ({
        contents: `
const off = () => { throw new Error('Web3 auth unavailable in this build'); };
export const createSiweMessage = off, fromHex = off, getAddress = off, toHex = off;`,
        loader: "js",
      }),
    );
  },
};

const bundle = async (path, platform = "browser", plugins = []) =>
  (
    await build({
      entryPoints: [path],
      bundle: true,
      format: "esm",
      platform,
      minify: true,
      legalComments: "none",
      write: false,
      target: "es2022",
      plugins,
    })
  ).outputFiles[0].text;

const lessonCSS = "src/think/lesson.css";
const html = source("index.html")
  .replace(/\s+/g, " ")
  .replace(/> </g, "><")
  .trim();
const shell = {
  "/v5/": ["text/html; charset=utf-8", html],
  "/v5/entry.js": [
    "text/javascript; charset=utf-8",
    await bundle("src/v5/entry.ts"),
  ],
  "/v5/style.css": [
    "text/css; charset=utf-8",
    source("style.css") +
      (fs.existsSync(lessonCSS)
        ? "\n" + fs.readFileSync(lessonCSS, "utf8")
        : ""),
  ],
  "/v5/app.webmanifest": [
    "application/manifest+json",
    JSON.stringify({
      name: "WitLap · Private preview",
      short_name: "WitLap V5",
      id: "/v5/",
      start_url: "/v5/",
      scope: "/v5/",
      display: "standalone",
      background_color: "#faf9f6",
      theme_color: "#faf9f6",
      lang: "en-IN",
      icons: [192, 512].map((size) => ({
        src: "/icon-" + size + ".png",
        sizes: size + "x" + size,
        type: "image/png",
      })),
    }),
  ],
};
shell["/v5/connect.js"] = [
  "text/javascript; charset=utf-8",
  await bundle("src/rc/connect.ts", "browser", [authTrimPlugin]),
];
// Minify CSS before fingerprinting so cache identity always names the served bytes.
shell["/v5/style.css"][1] = (
  await transform(shell["/v5/style.css"][1], {
    loader: "css",
    minify: true,
    target: "es2022",
  })
).code;
const stamp = createHash("sha256")
  .update(JSON.stringify(shell) + source("sw.js"))
  .digest("hex")
  .slice(0, 16);
shell["/v5/sw.js"] = [
  "text/javascript; charset=utf-8",
  (
    await transform(source("sw.js").replace("__REV__", stamp), {
      loader: "js",
      minify: true,
      target: "es2022",
    })
  ).code,
];

const lesson = process.argv.includes("--with-private-pip")
  ? JSON.parse(fs.readFileSync(dir + "/series.json", "utf8"))
  : process.argv.includes("--with-private-r1")
    ? JSON.parse(fs.readFileSync(dir + "/lesson.json", "utf8"))
    : {};
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const commit = git("rev-parse", "--verify", "HEAD");
if (!/^[a-f0-9]{40}$/.test(commit)) throw Error("Expected Git commit SHA");
const dirty = git(
  "status",
  "--porcelain",
  "--",
  "src",
  "worker",
  "tools/build-v5.mjs",
  "package-lock.json",
);
const buildInfo = {
  release: "5.0.0-rc.4.3",
  commit,
  environment: "staging",
  builtAt: new Date().toISOString(),
  shellDigest: stamp,
  buildId:
    "rc4-3-" +
    commit.slice(0, 12) +
    "-" +
    stamp.slice(0, 12) +
    (dirty ? "-local" : "") +
    (Object.keys(lesson).length ? "-media" : ""),
};

// Length-prefixed UTF-8 frame avoids JSON escaping overhead on bundled JS/CSS/HTML.
const enc = new TextEncoder();
const parts = [];
for (const [key, [type, body]] of Object.entries(shell)) {
  for (const s of [key, type, body]) {
    const b = enc.encode(s);
    const len = Buffer.alloc(4);
    len.writeUInt32BE(b.length);
    parts.push(len, b);
  }
}
const compressed = deflateRawSync(Buffer.concat(parts), { level: 9 });

// Base91 packs 13–14 bits per 2 printable ASCII characters (~1.23x vs Z85's 1.25x).
const alphabet =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!#$%&()*+,-./:;<=>?@[]^_`{|}~";
let b = 0,
  n = 0,
  packed = "";
for (const byte of compressed) {
  b |= byte << n;
  n += 8;
  if (n > 13) {
    let v = b & 8191;
    if (v > 88) {
      b >>= 13;
      n -= 13;
    } else {
      v = b & 16383;
      b >>= 14;
      n -= 14;
    }
    packed += alphabet[v % 91] + alphabet[Math.floor(v / 91)];
  }
}
if (n) {
  packed += alphabet[b % 91];
  if (n > 7 || b > 90) packed += alphabet[Math.floor(b / 91)];
}

fs.writeFileSync(dir + "/version.json", JSON.stringify(buildInfo) + "\n");
fs.writeFileSync(
  dir + "/files.js",
  "export const shell=" +
    JSON.stringify({ alphabet, packed }) +
    ",lesson=" +
    JSON.stringify(lesson) +
    ",buildInfo=" +
    JSON.stringify(buildInfo) +
    ";",
);
const js = await bundle("worker/v5.ts", "neutral");
if (
  /npkqqghuqrfftumsvbkg|sb_secret_|service_role|GOCSPX-/.test(
    js + JSON.stringify(shell),
  ) ||
  js.includes("SIM-BLOCK-") ||
  js.includes("SIM-WORKSHOP")
)
  throw Error("Isolation check failed");
fs.writeFileSync(dir + "/stage.mjs", js);
console.log("V5 shell", stamp, "private assets", Object.keys(lesson).length);
