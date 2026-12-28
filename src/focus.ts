import { focusRule, limits } from "./evidence.ts";
export type Half = { hit: number; extra: number };
export type Focus = { day: number; a: Half; b: Half };
export function validFocus(f?: Focus): f is Focus {
  return (
    !!f &&
    Number.isSafeInteger(f.day) &&
    [f.a, f.b].every(
      (h) =>
        h &&
        Number.isInteger(h.hit) &&
        h.hit >= 0 &&
        h.hit <= 24 &&
        Number.isInteger(h.extra) &&
        h.extra >= 0 &&
        h.extra <= 6,
    )
  );
}
// True = circle. Balance the opportunities in each half, then permute.
export function sequence(random = Math.random) {
  const half = () => {
    const a = Array.from({ length: 30 }, (_, i) => i < 24);
    for (let i = 29; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  return [...half(), ...half()];
}
export function tally(day: number, shapes: boolean[], taps: boolean[]): Focus {
  if (
    shapes.length !== 60 ||
    taps.length !== 60 ||
    !shapes.concat(taps).every((v) => typeof v === "boolean")
  )
    throw Error("Incomplete round");
  function part(n: number) {
    const s = shapes.slice(n, n + 30);
    if (s.filter(Boolean).length !== 24) throw Error("Invalid round");
    return {
      hit: s.filter((v, i) => v && taps[i + n]).length,
      extra: s.filter((v, i) => !v && taps[i + n]).length,
    };
  }
  return { day, a: part(0), b: part(30) };
}
export function focusView(f: Focus) {
  const hit = f.a.hit + f.b.hit,
    extra = f.a.extra + f.b.extra;
  const tip =
    hit + extra === 0
      ? "No responses registered. Check the button or Space key and practise again. Waiting on every shape does not show whether you saw each one."
      : hit + extra === 60
        ? "A response registered on every shape. Try the practice round again and let the diamonds pass."
        : extra > 0 && hit < 48
          ? "Both kinds of error occurred. Practise naming each shape silently before tapping. Try one quiet minute on the same device another day."
          : extra > 0
            ? "You tapped on some diamonds. Before each tap, check the shape instead of following the rhythm."
            : hit < 48
              ? "Some circles passed without a tap. Keep a finger near the button and try again another day with interruptions muted."
              : "You followed the rule on all 60 shapes. Try using the same pause to check a real instruction before acting.";
  return {
    hit,
    extra,
    miss: 48 - hit,
    held: 12 - extra,
    tip,
    first: `${f.a.hit}/24 circles tapped · ${f.a.extra}/6 diamond taps`,
    second: `${f.b.hit}/24 circles tapped · ${f.b.extra}/6 diamond taps`,
  };
}
export function focusResult(f: Focus) {
  const v = focusView(f);
  return `<section class="focusReport"><div class="tag">One-minute focus round</div><h3>${v.hit} of 48 circles tapped</h3>
 <div class="duo"><div><strong>${v.miss}</strong>Circles missed</div><div><strong>${v.extra}</strong>Diamond taps</div></div>
 <p>You waited on ${v.held} of 12 diamonds. Each half contained the same number of each shape.</p>
 <p><b>First 30 seconds</b><br>${v.first}</p><p><b>Last 30 seconds</b><br>${v.second}</p>
 <p>${v.tip}</p><p class="fine">Device timing, strategy and interruptions can all affect a tap. A difference between halves cannot tell us how long you can focus. [8–11]</p></section>`;
}
export function focusStart() {
  return `<p>Can you keep one rule in mind as the shapes change?</p><div class="shapeKey"><b><i class="orb"></i>Tap for circles</b><b><i class="gem"></i>Wait on diamonds</b></div>
 <p>${focusRule}</p><p>Use the response pad or Space. Four unscored shapes come first. Switching tabs or leaving stops the round. You can skip it without changing your lap score.</p>
 <p class="fine">This is a timed visual exercise. ${limits}</p>
 <button class="primary" data-act="practice">Practise 4 shapes</button><button class="link" data-act="close">Skip for now</button>`;
}
// Practice teaches the rule at the player's own pace. Its choices are never saved.
function warmup(el: HTMLElement) {
  let i = 0,
    n = 0,
    alive = true;
  const shapes = [true, false, true, false];
  function display() {
    if (!alive) return;
    if (i === shapes.length) {
      el.innerHTML = `<p>${n}/4 practice decisions matched the rule. Nothing from practice is saved.</p><p>The timed round has a single response pad. Tap it for each circle. When you see a diamond, do nothing. A new shape appears every second.</p><button class="primary" data-act="run">Start 60 seconds</button><button class="link" data-act="practice">Repeat practice</button>`;
    } else {
      el.innerHTML = `<div class="focusRun"><p>Shape ${i + 1} of 4 · Take your time</p><div class="stimulus"><i role="img" aria-label="${shapes[i] ? "Circle" : "Diamond"}" class="${shapes[i] ? "orb" : "gem"}"></i></div><p>What would you do?</p><button class="minor">Tap</button> <button class="minor">Wait</button><p class="fine">Tap for circles. Wait for diamonds.</p></div>`;
      el.querySelectorAll("button").forEach(
        (b, j) =>
          (b.onclick = () => {
            if (shapes[i] === (j === 0)) n++;
            i++;
            display();
          }),
      );
    }
    el.querySelector("button")?.focus({ preventScroll: true });
  }
  display();
  return () => {
    alive = false;
  };
}
// Use one monotonic clock, independent of the browser animation frame rate.
// Timer deadlines are absolute. A hidden tab or badly delayed cue invalidates the round.
export function runFocus(
  el: HTMLElement,
  day: number,
  practice: boolean,
  finish: (f: Focus) => void,
) {
  if (practice) return warmup(el);
  const shapes = sequence(),
    taps: boolean[] = [];
  el.innerHTML = `<div class="focusRun"><p>60 seconds · Tap only for circles</p><div class="track"><b></b></div><div class="stimulus"></div>
 <button class="pad" aria-label="Tap for circle">Tap for circle</button><p class="fine">Use the pad or Space. Wait on diamonds.</p><button class="link" data-act="close">Stop round</button></div>`;
  const pad = el.querySelector<HTMLButtonElement>(".pad")!,
    stage = el.querySelector<HTMLElement>(".stimulus")!,
    bar = el.querySelector<HTMLElement>(".track b")!;
  pad.focus({ preventScroll: true });
  let timer = 0,
    alive = true,
    at = -1,
    pressed = false;
  const start = performance.now() + 3000;
  function press() {
    const t = performance.now() - start;
    if (!alive || at < 0 || Math.floor(t / 1000) !== at || pressed) return;
    pressed = true;
    pad.classList.add("tapped");
    pad.textContent = "Tap recorded";
  }
  function key(ev: KeyboardEvent) {
    if (ev.code === "Space" && document.activeElement === pad) {
      ev.preventDefault();
      if (!ev.repeat) press();
    }
  }
  function cancel() {
    if (!alive) return;
    alive = false;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", hide);
    window.removeEventListener("pagehide", interrupt);
    document.removeEventListener("keydown", key);
  }
  function interrupt() {
    if (!alive) return;
    cancel();
    el.innerHTML =
      '<p>Timing was interrupted or the tab was hidden. No score was saved. Keep this tab visible and restart when ready.</p><button class="primary" data-act="run">Restart 60 seconds</button><button class="link" data-act="close">Back to WitLap</button>';
  }
  function hide() {
    if (document.hidden) interrupt();
  }
  function schedule(deadline: number, callback: () => void) {
    timer = window.setTimeout(
      () => {
        if (!alive) return;
        if (!el.isConnected || !el.closest("dialog")?.open) {
          cancel();
          return;
        }
        if (document.hidden || performance.now() - deadline > 150) {
          interrupt();
          return;
        }
        if (performance.now() < deadline) {
          schedule(deadline, callback);
          return;
        }
        callback();
      },
      Math.max(0, Math.ceil(deadline - performance.now())),
    );
  }
  function show(i: number) {
    if (i < 0) {
      stage.innerHTML = `<strong>${-i}</strong>`;
      schedule(start + 1000 * (i + 1), () => show(i + 1));
      return;
    }
    if (i > 0) taps.push(pressed);
    if (i === 60) {
      cancel();
      finish(tally(day, shapes, taps));
      return;
    }
    at = i;
    pressed = false;
    pad.classList.remove("tapped");
    pad.textContent = "Tap for circle";
    stage.innerHTML = `<i class="${shapes[i] ? "orb" : "gem"}"></i>`;
    bar.style.width = (100 * (i + 1)) / shapes.length + "%";
    schedule(start + i * 1000 + 800, () => {
      stage.replaceChildren();
      schedule(start + (i + 1) * 1000, () => show(i + 1));
    });
  }
  pad.addEventListener("pointerdown", (ev) => {
    if (ev.button === 0) press();
  });
  pad.addEventListener("click", (ev) => {
    if (ev.detail === 0) press();
  });
  document.addEventListener("keydown", key);
  document.addEventListener("visibilitychange", hide);
  window.addEventListener("pagehide", interrupt);
  show(-3);
  return cancel;
}
