// DOM-level unit tests for the single-file release. No network or player account.
const { JSDOM } = require("jsdom"),
  assert = require("node:assert/strict"),
  fs = require("node:fs");
const html = fs.readFileSync("WitLap_Preview.html", "utf8");
assert(
  html.includes("color-scheme:only light") ||
    html.includes("color-scheme: only light"),
);
assert(!html.match(/src="\/.*?\.webp"/));
const doc = new JSDOM(html, {
  runScripts: "outside-only",
  url: "https://test.invalid/",
  pretendToBeVisual: true,
});
const w = doc.window,
  d = w.document;
w.scrollTo = () => {};
w.matchMedia = () => ({ matches: false });
w.Element.prototype.scrollIntoView = () => {};
w.HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
};
w.HTMLDialogElement.prototype.close = function () {
  this.open = false;
};
w.TextEncoder = TextEncoder;
w.TextDecoder = TextDecoder;
w.fetch = async () => {
  throw Error("Unexpected network call");
};
w.eval(d.querySelector('script[type="module"]').textContent);
const one = (s) => {
  const el = d.querySelector(s);
  assert(el, s);
  return el;
};
const hit = (a) => one('[data-act="' + a + '"]').click();
const enter = (s, value) => {
  const e = one(s);
  e.value = value;
  e.closest("form").querySelector("button").click();
};
const saved = () => JSON.parse(w.localStorage.getItem("witlap:lap:1"));
try {
  assert.equal(
    one("#witlap-shell").style.backgroundColor,
    "rgb(250, 249, 246)",
  );
  assert(one("#board").textContent.includes("backpack"));
  one('#board [data-idx="1"]').click();
  assert.equal(saved().lap.phase, "advice");
  hit("revise");
  one('#sheet [data-idx="0"]').click();
  hit("next");
  hit("hide");
  hit("reread");
  hit("hide");
  one('#board [data-idx="1"]').click();
  hit("next");
  enter("#numeric input", "37");
  hit("next");
  one('#board [data-idx="0"]').click();
  hit("revise");
  one('#sheet [data-idx="1"]').click();
  hit("next");
  enter("#numeric input", "40");
  hit("next");
  assert.equal(saved().lap.phase, "done");
  assert.equal(saved().history[0].final, 4);
  assert.equal(saved().history[0].initial, 4);
  assert.equal(d.querySelectorAll(".itemRow").length, 5);
  const real = JSON.stringify(saved());
  hit("stats");
  hit("demo");
  hit("library");
  hit("recall");
  enter("#recall textarea", "<b>800</b>");
  assert(one("#sheet").textContent.includes("<b>800</b>"));
  hit("got");
  hit("real");
  assert.equal(JSON.stringify(saved()), real);
  hit("library");
  one(".t1").click();
  one("#sheet [data-act=lesson]").click();
  enter("#attempt input", "500");
  assert.equal(saved().sessions[0].rating, "solo");
  hit("close");
  one(".t0").click();
  one("#sheet [data-act=lesson]").click();
  hit("cover");
  enter("#attempt input", "5");
  assert.equal(saved().sessions.length, 2);
  hit("close");
  one(".t4").click();
  one("#sheet [data-act=lesson]").click();
  d.querySelectorAll("#attempt textarea").forEach(
    (t) => (t.value = "private text"),
  );
  one("#attempt button").click();
  assert.equal(saved().sessions.at(-1).rating, "reviewed");
  assert(!JSON.stringify(saved()).includes("private text"));
  hit("close");
  hit("pad");
  d.querySelectorAll("#pad textarea").forEach(
    (t) => (t.value = "secret draft"),
  );
  one("#pad button").click();
  assert(one("#sheet textarea").value.includes("secret draft"));
  assert(!JSON.stringify(saved()).includes("secret draft"));
  hit("close");
  hit("plans");
  hit("interest");
  assert.match(one("#sheet").textContent, /doesn’t record/);
  console.log(
    "PASS: full lap, mistaken switch + correction, 5 rows, sandbox isolation, recall, coding, reading, writing, scratchpad and plans",
  );
} finally {
  w.close();
}
