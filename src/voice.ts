// Edited cues from WitLap's own intro. Playback is opt-in for this tab.
const clips = {
  hello: ["/pip-hello.mp3", "Hi, I’m Pip! Welcome to WitLap."],
  choose: ["/pip-choose.mp3", "Pick your answer first."],
  check: ["/pip-check.mp3", "Sometimes I’m wrong. Check my reasoning."],
  ready: ["/pip-ready.mp3", "Ready?"],
};
let enabled = false,
  current: HTMLAudioElement | undefined;
export function hush() {
  current?.pause();
  current = undefined;
}
export function say(name: keyof typeof clips) {
  hush();
  if (!enabled || document.hidden) return;
  const [url, words] = clips[name],
    live = document.querySelector<HTMLElement>("#pipCaption")!;
  live.textContent = words;
  const a = (current = new Audio(url));
  const finish = () => {
    if (current === a) {
      live.textContent = "";
      current = undefined;
    }
  };
  a.onended = finish;
  a.play().catch(() => {
    if (current === a) {
      live.textContent = "Voice unavailable. " + words;
      setTimeout(finish, 4200);
    }
  });
}
export function quiet() {
  hush();
  document.getElementById("pipCaption")!.textContent = "";
}
export function toggleVoice() {
  enabled = !enabled;
  quiet();
  const b = document.querySelector<HTMLButtonElement>("#voice")!;
  b.setAttribute("aria-pressed", String(enabled));
  b.title = enabled ? "Mute Pip" : "Turn on Pip’s voice";
  if (enabled) say("hello");
}
