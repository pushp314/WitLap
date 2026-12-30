import type { Profile, Memory } from "./model.ts";
export type Task = {
  id: string;
  name: string;
  q: string;
  labels: string[];
  key: string[];
  hint: string;
  why: string;
  study: string[];
};
export type Lesson = {
  lessonId: string;
  rule: string;
  transcript: string[];
  visualSteps: { image: string; description: string }[];
  items: Task[];
};
export function checkLesson(value: Lesson) {
  if (
    value?.lessonId !== "R1" ||
    value.items?.length !== 3 ||
    value.visualSteps?.length !== 3 ||
    !Array.isArray(value.transcript) ||
    !value.items.every(
      (t, i) =>
        t.id === "R1" + (i + 1) &&
        t.key.length === 4 + 2 * i &&
        t.labels.length === t.key.length &&
        t.study.length === t.key.length,
    )
  )
    throw Error("Unsupported practice");
  return value;
}
export function recall(p: Profile, t: Task, input: string[] | null): Memory {
  if (
    !p.studying ||
    p.studying.id !== t.id ||
    (!p.studying.hidden && input) ||
    (input && input.length !== t.key.length)
  )
    throw Error("Open the task first");
  const first = {
    guided: p.guided,
    help: p.studying.help || !input,
    revealed: !input,
    correct: input
      ? t.key.map((k, i) => input[i].trim().toLowerCase() === k)
      : [],
  };
  if (!p.memory[t.id]) p.memory[t.id] = first;
  delete p.studying;
  return first;
}
export function rehearsal(
  el: HTMLElement,
  saved: boolean,
  done: () => void,
  original: () => void,
) {
  const shapes = [true, false, false, true, true, false, true, true];
  let i = 0;
  let message = "";
  function show() {
    const end = i === shapes.length,
      circle = shapes[i];
    el.innerHTML = end
      ? '<h2>Practice complete</h2><p>Your timed result is unchanged.</p><button class="cta">Repeat</button>' +
        (saved ? "<button>View original</button>" : "") +
        "<button>Done</button>"
      : '<p class="tag">Untimed · ' +
        (i + 1) +
        " / " +
        shapes.length +
        '</p><div class="stimulus"><i role="img" aria-label="' +
        (circle ? "Circle" : "Diamond") +
        '" class="' +
        (circle ? "orb" : "gem") +
        '"></i></div>' +
        '<div class="pair"><button>Tap</button><button>Wait</button></div><p aria-live="polite">' +
        message +
        "</p><small>Tap for circles. Wait on diamonds.</small>";
    const buttons = el.querySelectorAll("button");
    buttons.forEach(
      (b, j) =>
        (b.onclick = () => {
          if (end) {
            if (j === 0) {
              i = 0;
              message = "";
              show();
            } else if (saved && j === 1) original();
            else done();
          } else {
            message =
              (circle === (j === 0) ? "Right. " : "Try again next time. ") +
              (circle ? "Tap the circle." : "Wait on the diamond.");
            i++;
            show();
          }
        }),
    );
    buttons[0].focus();
  }
  show();
}
