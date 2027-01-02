import {
  advanceRatesSession,
  checkRatesEligibility,
  deriveRatesView,
  SYNTHETIC_RATES_MAPPINGS,
  type RatesAction,
  type RatesView,
  type RateGuess,
} from "../../think/rates.ts";
import { RatesStore } from "../../think/rates-device.ts";
import type { Lap } from "../model.ts";

type Host = {
  button: (id: string, label: string, style?: string) => string;
  safe: (s: unknown) => string;
  enter: () => void;
  leave: () => void;
  active: () => boolean;
  out: (s: string) => void;
  render: () => void;
};
export function hourLesson(h: Host) {
  const b = h.button,
    esc = h.safe;
  let store = new RatesStore(),
    owner = "",
    blocked = false,
    saving = false;
  const view = () =>
    store.session &&
    deriveRatesView(
      store.session,
      Date.now(),
      store.dispute ? { dispute: store.dispute } : undefined,
    );
  async function load(db: IDBDatabase | undefined, id: string) {
    const current = (store = new RatesStore());
    owner = id;
    blocked = false;
    try {
      await current.open(db, id);
    } catch {
      if (current === store) blocked = true;
    }
  }
  const warning = () => {
    const d = store.dispute;
    const disputeNote =
      d?.status === "unresolved"
        ? '<p role="alert">Sync conflict paused. Disputed credit is withheld until resolved. Affected slots: ' +
          esc(d.slots.join(", ") || "unknown") +
          ". Both copies are preserved.</p>"
        : "";
    return blocked
      ? '<p role="alert">Couldn’t save or verify this lesson. Your saved copy is unchanged. Reload to check it.</p>' +
          b("reload", "Reload saved copy") +
          disputeNote
      : disputeNote +
          (store.local
            ? '<p role="status">This lesson lasts only in this tab.</p>'
            : "");
  };
  const status = () => {
    const v = view();
    return blocked
      ? "unavailable"
      : !v
        ? "new"
        : v.dispute?.status === "unresolved"
          ? "disputed"
          : v.paused || v.stage !== "summary"
            ? "resume"
            : v.canStartReview
              ? "due"
              : "done";
  };
  function evidence(v: RatesView) {
    const e = v.evidence!;
    const a = e.application,
      r = e.recall;
    const support = [
      a.assisted ? "with help" : "",
      a.declaredGuess ? "marked as a guess" : "",
      a.exposureStatus === "repeat" ? "already seen" : "",
      a.exposureStatus === "unknown" ? "prior history unknown" : "",
      a.disputed ? "disputed — credit withheld" : "",
    ]
      .filter(Boolean)
      .join(", ");
    const first = !a.attempted
      ? "Not tried yet"
      : a.disputed
        ? "Disputed — credit withheld until resolved"
        : a.independentEligible
          ? a.independentSuccess
            ? "Correct on your own"
            : "Missed on your own"
          : (a.firstCorrect ? "Correct" : "Missed") +
            (support ? ", " + support : ", practice only");
    const excl = [
      r.assistedAttempts ? r.assistedAttempts + " with help" : "",
      r.declaredGuessAttempts ? r.declaredGuessAttempts + " guessed" : "",
      r.repeatAttempts ? r.repeatAttempts + " repeat" : "",
      r.unknownExposureAttempts
        ? r.unknownExposureAttempts + " prior history unknown"
        : "",
      r.disputedAttempts ? r.disputedAttempts + " disputed" : "",
    ].filter(Boolean);
    const recallText = r.totalAttempts
      ? (r.independentAttempts
          ? r.independentSuccesses +
            " of " +
            r.independentAttempts +
            " correct on your own"
          : "No independent answers") +
        (excl.length ? " · " + excl.join(", ") : "")
      : "None yet";
    const priorUnknown = store.session?.exposure.status === "unknown";
    const hasStartReview = v.availableActions.includes("start_review");
    const hasStartPractice = v.availableActions.includes("start_practice_review");
    const nextLine =
      v.reviewAvailability === "unresolved_conflict"
        ? "Sync conflict paused. Disputed credit is withheld from score, streak, recall and scheduling until resolved."
        : v.reviewAvailability === "paused"
          ? "Lesson paused." +
            (v.freshReviewsRemaining && !priorUnknown
              ? v.due?.calendarDayReady
                ? " Resume to check what’s ready."
                : v.due?.dueDateIst
                  ? " Next check · " + esc(v.due.dueDateIst) + " (India time)."
                  : ""
              : priorUnknown && v.due?.dueDateIst && !v.due.calendarDayReady
                ? " Prior history is unknown. Next practice check · " +
                  esc(v.due.dueDateIst) +
                  " (India time)."
                : priorUnknown
                  ? " Prior history is unknown; resume to check practice options."
                  : "")
          : v.reviewAvailability === "fresh_available"
            ? hasStartReview
              ? "A new problem is ready."
              : hasStartPractice
                ? "Voluntary practice is ready."
                : "No check is open right now."
            : v.reviewAvailability === "not_due"
              ? "Next check · " + esc(v.due?.dueDateIst) + " (India time)"
              : v.reviewAvailability === "unknown_exposure"
                ? "Prior history is unknown, so no check counts as new." +
                  (hasStartPractice
                    ? " Voluntary practice is ready."
                    : v.due && !v.due.calendarDayReady && v.due.dueDateIst
                      ? " Next practice check · " +
                        esc(v.due.dueDateIst) +
                        " (India time)."
                      : " No more practice checks remain in this preview.")
                : v.reviewAvailability === "exhausted"
                  ? "You’ve tried every fresh check in this preview." +
                    (hasStartPractice
                      ? " Voluntary repeat practice is ready."
                      : v.due && !v.due.calendarDayReady && v.due.dueDateIst
                        ? " Next repeat practice · " +
                          esc(v.due.dueDateIst) +
                          " (India time)."
                        : "")
                  : "Next check updates once this step finishes.";
    return (
      '<dl class="hour-proof"><div><dt>Cart</dt><dd>Guided practice</dd></div><div><dt>Water tank</dt><dd>' +
      first +
      (a.retried
        ? a.retryCorrected
          ? " · corrected on retry"
          : " · retried"
        : "") +
      "</dd></div><div><dt>Later checks</dt><dd>" +
      recallText +
      "</dd></div></dl>" +
      "<p>" +
      nextLine +
      "</p>"
    );
  }
  function card() {
    const s = status();
    if (s === "unavailable") return warning();
    return b(
      "hour:open",
      s === "new"
        ? "Scale to one hour · Try with Pip"
        : s === "disputed"
          ? "Scale to one hour · Conflict paused"
          : s === "resume"
            ? "Resume · Scale to one hour"
            : s === "due"
              ? "Review · Scale to one hour"
              : "Scale to one hour · See results",
      "list",
    );
  }
  function offer(l: Lap) {
    if (status() !== "new" || !l.packet.synthetic) return null;
    const result = checkRatesEligibility({
      lap: l,
      lapOwner: owner,
      currentOwner: owner,
      allowSynthetic: true,
      mappings: SYNTHETIC_RATES_MAPPINGS,
    });
    return result.eligible ? result.source : null;
  }
  // The supplied visual represents the starting duration. Extend the time axis
  // to an hour for shorter durations, without revealing hidden quantities.
  function diagram(v: RatesView) {
    const x = v.visual!,
      p = v.problem!,
      n = Math.max(x.hourBlocks, x.totalBlocks),
      value = x.blocks[0].value;
    const initial = v.solution ? x.hourBlocks : x.totalBlocks;
    const parts = Array.from(
      { length: n },
      (_, i) =>
        '<span class="' +
        (i < initial ? "lit " : "") +
        (i >= x.totalBlocks ? "extension" : "") +
        '">' +
        (value ?? "?") +
        "</span>",
    ).join("");
    return (
      '<div class="time-board"><div class="spread"><b>Time blocks</b><strong>' +
      x.blockMinutes +
      ' min each</strong></div><div class="time-parts" aria-hidden="true">' +
      parts +
      "</div>" +
      '<output id="duration" for="duration-range" aria-live="polite"></output>' +
      '<label for="duration-range">Move to one hour</label><input type="range" id="duration-range" min="1" max="' +
      n +
      '" value="' +
      initial +
      '" step="1" aria-describedby="time-note">' +
      '<div class="spread"><span>' +
      x.blockMinutes +
      " min</span><span>" +
      n * x.blockMinutes +
      " min</span></div>" +
      '<small id="time-note">' +
      esc(x.scaleLabel) +
      ". " +
      p.quantity +
      " " +
      esc(p.quantityUnit) +
      " across " +
      x.totalBlocks +
      " equal blocks." +
      (x.hourBlocks > x.totalBlocks
        ? " Extend the pattern to fill an hour."
        : "") +
      " Use the slider or arrow keys.</small></div>"
    );
  }
  function draw() {
    const el = document.querySelector<HTMLInputElement>("#duration-range"),
      v = view();
    if (!el || !v?.visual || !v.problem) return;
    const n = el.valueAsNumber,
      minutes = n * v.visual.blockMinutes,
      q = v.visual.blocks[0].value;
    document
      .querySelectorAll(".time-parts span")
      .forEach((s, i) => s.classList.toggle("lit", i < n));
    const label =
      n +
      " block" +
      (n === 1 ? "" : "s") +
      " · " +
      minutes +
      " min" +
      (q === null ? "" : " · " + n * q + " " + v.problem.quantityUnit) +
      (minutes === 60 ? " · 1 hour" : "");
    document.querySelector("#duration")!.textContent = label;
    el.setAttribute("aria-valuetext", label);
  }
  function screen() {
    const v = view();
    if (!v || blocked)
      return "<h1>Scale to one hour</h1>" + warning() + b("hour:exit", "Back");
    const p = v.problem,
      a = v.firstAttempt,
      isCoach = p?.role === "coach",
      solved = v.solution;
    const isRepeatApp =
      p?.role === "application" && v.activeExposure === "repeat";
    const isUnknownApp =
      p?.role === "application" && v.activeExposure === "unknown";
    const isRepeatReview =
      p?.role === "review" && v.activeReviewKind === "repeat";
    const isUnknownReview =
      p?.role === "review" && v.activeReviewKind === "unknown";
    const can = (op: RatesAction["type"]) => v.availableActions.includes(op);
    const tag =
      v.dispute?.status === "unresolved"
        ? "Conflict paused"
        : v.stage === "guess"
          ? "01 · Predict"
          : isCoach
            ? "02 · Build an hour"
            : p?.role === "application"
              ? isRepeatApp
                ? "03 · Repeat practice"
                : isUnknownApp
                  ? "03 · Practice (history unknown)"
                  : "03 · Your turn"
              : p
                ? isRepeatReview
                  ? "Practice · Repeat"
                  : isUnknownReview
                    ? "Practice · History unknown"
                    : "Recall · New problem"
                : "Your evidence";
    const top =
      '<div class="spread"><div class="tag">' +
      tag +
      "</div>" +
      b("hour:exit", p ? "Pause" : "Close", "quiet") +
      "</div>" +
      warning();
    if (!p)
      return (
        top +
        '<h1>Scale to one hour</h1><section class="panel" aria-label="' +
        esc(v.accessibleLabel) +
        '">' +
        evidence(v) +
        "<small>Only first tries without hints, reveals, guesses or repeat exposure count as independent. Results stay on this device.</small>" +
        (can("resume")
          ? b("hour:resume", "Resume lesson", "cta")
          : can("start_review")
            ? b("hour:review", "Try a new problem", "cta")
            : can("start_practice_review")
              ? b(
                  "hour:practice",
                  v.reviewAvailability === "unknown_exposure"
                    ? "Practice check (unscored)"
                    : "Practise a repeat (unscored)",
                )
              : "") +
        b("hour:exit", "Finish here") +
        "</section>"
      );
    const pip = (words: string) =>
      '<div class="tutor"><img src="/reader.webp" width="62" height="62" alt="Pip"><p>' +
      words +
      "</p></div>";
    if (v.guessOptions)
      return (
        top +
        '<h1>What changes in an hour?</h1><section class="panel hour-guess"><div class="trip"><b>60 km</b><span>in</span><b>90 min</b></div>' +
        pip(
          "The cart keeps the same pace. In just 60 minutes, how far will it go compared with 60 km?",
        ) +
        '<div class="options">' +
        v.guessOptions
          .map((o, i) =>
            b(
              "hour:" + o.id,
              [
                "Less than 60 km",
                "Exactly 60 km",
                "More than 60 km",
                "I’m unsure",
              ][i],
            ),
          )
          .join("") +
        "</div><small>Make a prediction. This part is unscored.</small></section>"
      );
    const missed = a && !a.correct && !v.retry;
    const title = a
      ? a.correct
        ? a.independentEligible
          ? "You solved this question on your first try without hints."
          : "Correct (practice only)."
        : v.retry?.correct
          ? "You corrected this question after practice."
          : v.retry
            ? "Let’s work it through."
            : "Check the time."
      : isCoach
        ? "Build one hour."
        : p.role === "application"
          ? isRepeatApp
            ? "Repeat practice."
            : isUnknownApp
              ? "Practice check (history unknown)."
              : "A change of scene."
          : isRepeatReview
            ? "Voluntary repeat practice."
            : isUnknownReview
              ? "Practice check (unscored)."
              : "Try from memory.";
    const idea =
      isCoach && !a
        ? pip(
            (v.declaredGuess === "smaller"
              ? "You predicted less. "
              : v.declaredGuess === "unsure"
                ? "Let’s compare. "
                : "Check your prediction. ") +
              "An hour is shorter than the trip. How many equal blocks fit?",
          )
        : "";
    const support = v.hints.length ? pip(esc(v.hints.at(-1))) : "";
    const work =
      solved && v.visual
        ? '<div class="method"><strong>' +
          esc(solved.rateText) +
          "</strong><p>" +
          p.quantity +
          " ÷ " +
          v.visual.totalBlocks +
          " = " +
          v.visual.blocks[0].value +
          " " +
          esc(p.quantityUnit) +
          " per block. One hour takes " +
          v.visual.hourBlocks +
          " blocks.</p><b>" +
          esc(solved.blockSumText) +
          "</b><details><summary>Another way</summary>Divide by the time in hours.<p>" +
          esc(solved.alternativeText) +
          "</p></details></div>"
        : "";
    const feedback = a
      ? '<p class="attempt">First answer · ' +
        esc(a.submitted) +
        " " +
        esc(p.inputUnit) +
        (a.correct ? " · correct" : " · missed") +
        (a.assisted ? " · with help" : "") +
        (a.declaredGuess ? " · guess" : "") +
        (a.exposureStatus === "repeat" ? " · repeat" : "") +
        (a.exposureStatus === "unknown" ? " · history unknown" : "") +
        (v.retry
          ? "<br>Retry · " +
            esc(v.retry.submitted) +
            " " +
            esc(p.inputUnit) +
            (v.retry.correct ? " · correct" : " · missed") +
            (v.retry.afterSolution ? " after solution" : "")
          : "") +
        "</p>"
      : "";
    const check =
      missed && !solved
        ? pip(
            p.minutes > 60
              ? "An hour is shorter. Should the amount get smaller or larger?"
              : p.minutes < 60
                ? "An hour is longer. Which way should the amount change?"
                : "How many minutes are in one hour?",
          )
        : "";
    const reflect =
      missed && !solved
        ? '<details class="reflect"><summary>What did you try?</summary><details><summary>I used minutes as hours</summary><p>Divide minutes by 60 first. For example, 30 minutes is half an hour, so an hour covers twice as much.</p></details><details><summary>I scaled the wrong way</summary><p>Imagine the first minute. Each extra minute adds the same amount. Compare the original time with 60 before choosing an operation.</p></details><details><summary>Not sure</summary><p>Break the starting time into equal blocks that also make 60 minutes, then find one block before scaling.</p></details><details><summary>Something else</summary><p>Write the units beside your numbers. What quantity would one equal block represent?</p></details></details>'
        : "";
    const notebook = isCoach
      ? '<details class="paper"><summary>Work it out on paper</summary><p>Draw six equal boxes. Share 60 km across them. Circle the boxes for one hour. What stays the same in each box?</p><small>Keep your notes on paper. Only submit the total.</small></details>'
      : "";
    const form =
      can("submit_answer") || can("retry")
        ? '<form id="hour-answer"><label for="hour-value">' +
          (can("retry") ? "Try again" : "Your answer") +
          " · " +
          esc(p.inputUnit) +
          '</label><input id="hour-value" name="value" required inputmode="numeric" pattern="[0-9]{1,6}" maxlength="6" autocomplete="off" placeholder="Whole number">' +
          (can("submit_answer")
            ? '<label class="guess"><input type="checkbox" name="guess"> I’m guessing</label>'
            : "") +
          '<button class="cta">' +
          (can("retry") ? "Check retry" : "Check answer") +
          "</button></form>"
        : "";
    const tools =
      (can("hint")
        ? b("hour:hint", v.helpLevel ? "Another hint" : "Ask Pip for a hint")
        : "") +
      (can("reveal") ? b("hour:reveal", "Show worked answer", "quiet") : "");
    return (
      top +
      "<h1>" +
      title +
      '</h1><div class="hour-layout"><section class="task" aria-label="' +
      esc(v.accessibleLabel) +
      '"><p>' +
      esc(
        p.context.replace(/^Synthetic example: (.)/, (_, x) => x.toUpperCase()),
      ) +
      "</p><h2>" +
      esc(p.prompt) +
      "</h2>" +
      feedback +
      idea +
      support +
      check +
      reflect +
      (v.visual ? diagram(v) : "") +
      work +
      notebook +
      '</section><section class="response">' +
      form +
      tools +
      (!a && !isCoach
        ? "<small>" +
          (isRepeatApp || isUnknownApp || isRepeatReview || isUnknownReview
            ? "This check counts as practice only (not an independent first attempt)."
            : v.helpLevel || v.revealed
              ? "This try counts as guided practice."
              : "Try mentally or on paper. Hints, reveals and guesses count as practice only.") +
          "</small>"
        : "") +
      (can("continue")
        ? b(
            "hour:next",
            isCoach ? "Try a different problem" : "See my results",
            missed ? "quiet" : "cta",
          )
        : "") +
      "</section></div>"
    );
  }
  async function run(op: string, lap?: Lap, form?: HTMLFormElement) {
    if (saving) return;
    if (op === "exit") {
      h.leave();
      return;
    }
    if (blocked) {
      if (op === "open") h.enter();
      return;
    }
    if (op === "export") {
      const result = view()?.evidence;
      if (!result) return;
      const file = document.createElement("a");
      file.download = "witlap-one-hour-results.json";
      file.href = URL.createObjectURL(
        new Blob([JSON.stringify(result, null, 2)], {
          type: "application/json",
        }),
      );
      file.click();
      setTimeout(() => URL.revokeObjectURL(file.href), 10000);
      return;
    }
    const opening = op === "open" || op === "repair",
      current = store.session;
    if (store.dispute?.status === "unresolved" && !opening) {
      h.out("Sync conflict paused. Disputed credit is withheld until resolved.");
      return;
    }
    if (!opening && (!h.active() || !current)) return;
    const source = op === "repair" && lap ? offer(lap) : null;
    if (op === "repair" && !source) return;
    const atMs = Date.now();
    if (opening && current && (!current.paused && status() !== "due" || status() === "disputed")) {
      h.enter();
      return;
    }
    const action = (): RatesAction => {
      const base = { atMs, expectedSeq: current!.seq };
      if (op === "resume") return { ...base, type: "resume" };
      if (opening || op === "review")
        return { ...base, type: current!.paused ? "resume" : "start_review" };
      if (op === "practice") return { ...base, type: "start_practice_review" };
      if (form) {
        const data = new FormData(form),
          value = String(data.get("value"));
        return current!.stage.endsWith("_feedback")
          ? { ...base, type: "retry", value }
          : { ...base, type: "submit_answer", value, guess: data.has("guess") };
      }
      if (op === "hint" || op === "reveal") return { ...base, type: op };
      if (op === "next") return { ...base, type: "continue" };
      return { ...base, type: "declare_guess", value: op as RateGuess };
    };
    const result = current
      ? advanceRatesSession(current, action())
      : store.createSession({
          atMs,
          source: source ?? "standalone",
          allowSynthetic: true,
        });
    if (!result.ok) {
      h.out(result.message);
      return;
    }
    const slot = store,
      launchPage = history.state?.page;
    const previous = document.querySelector("#hour-answer");
    const slider =
      document.querySelector<HTMLInputElement>("#duration-range")?.value;
    const draft = previous ? new FormData(previous as HTMLFormElement) : null;
    saving = true;
    try {
      await slot.save(result.session);
    } catch {
      if (slot === store) blocked = true;
    } finally {
      saving = false;
    }
    if (slot !== store || (opening && launchPage !== history.state?.page))
      return;
    if (opening) {
      h.enter();
      return;
    }
    if (!h.active()) return;
    h.render();
    if ((op === "hint" || op === "reveal") && draft) {
      const field = document.querySelector<HTMLInputElement>("#hour-value");
      if (field) field.value = String(draft.get("value") ?? "");
      const guess = document.querySelector<HTMLInputElement>(".guess input");
      if (guess) guess.checked = draft.has("guess");
      const range = document.querySelector<HTMLInputElement>("#duration-range");
      if (op === "hint" && range && slider) {
        range.value = slider;
        draw();
      }
    }
  }
  return {
    load,
    screen,
    run,
    card,
    status,
    draw,
    offer,
    busy: () => saving,
    summary: () => {
      const v = view();
      return !blocked && v?.evidence
        ? '<section class="panel"><h2>Scale to one hour</h2>' +
            evidence(v) +
            card() +
            b("hour:export", "Download one-hour results", "quiet") +
            "</section>"
        : card();
    },
  };
}
