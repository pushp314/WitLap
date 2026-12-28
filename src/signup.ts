type BotCheck = {
  render: (el: Element, options: Record<string, unknown>) => string;
  remove: (id: string) => void;
  reset: (id: string) => void;
};
const endpoint = import.meta.env.VITE_SIGNUP_URL || "";
const key = import.meta.env.VITE_TURNSTILE_SITE_KEY || "";
export const canJoin = Boolean(
  endpoint.startsWith("https://") && key && import.meta.env.VITE_SUPPORT_EMAIL,
);
let controller: BotCheck | undefined;
function loadWidget(): Promise<BotCheck> {
  if (controller) return Promise.resolve(controller);
  return new Promise((ok, fail) => {
    const script = document.createElement("script");
    script.async = true;
    script.src =
      "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.onload = () => {
      controller = (window as Window & { turnstile?: BotCheck }).turnstile;
      if (controller) ok(controller);
      else fail();
    };
    script.onerror = () => fail();
    document.head.appendChild(script);
  });
}
export function showSignup(el: HTMLElement) {
  let token = "",
    id = "",
    alive = true;
  el.innerHTML =
    '<p>Occasional emails about the WitLap beta. No game answers are sent.</p><form><label>Email address<input type="email" required autocomplete="email" maxlength="254"></label><label><input type="checkbox" required> I’m 18 or older and want WitLap beta updates. I can opt out by email.</label><div id="check"></div><p role="status">Loading the Cloudflare check…</p><button disabled class="primary">Join the list</button></form>';
  const form = el.querySelector("form")!,
    status = el.querySelector("[role=status]")!,
    submit = el.querySelector("button")!;
  function retry() {
    token = "";
    submit.disabled = true;
    status.textContent = "Unable to verify. Please reopen this form online.";
  }
  loadWidget()
    .then((w) => {
      if (!alive) return;
      status.textContent = "";
      id = w.render(el.querySelector("#check")!, {
        sitekey: key,
        size: "flexible",
        action: "beta",
        callback: (v: string) => {
          token = v;
          submit.disabled = false;
          status.textContent = "";
        },
        "expired-callback": retry,
        "error-callback": retry,
      });
    })
    .catch(retry);
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (!token || submit.disabled) return;
    submit.disabled = true;
    status.textContent = "Joining…";
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        credentials: "omit",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(12000),
        body: JSON.stringify({
          email: form.querySelector("input")!.value.trim(),
          consent: true,
          token,
        }),
      });
      if (!res.ok || (await res.json()).ok !== true) throw Error();
      if (alive) {
        controller?.remove(id);
        id = "";
        form.innerHTML =
          '<p role="status">You’re on the list. Thanks for playing!</p>';
      }
    } catch {
      if (alive) {
        token = "";
        status.textContent = "Could not confirm signup. Please try again.";
        controller?.reset(id);
      }
    }
  };
  return () => {
    alive = false;
    if (id) controller?.remove(id);
  };
}
