import { backupApi, SyncError, type OAuthIntent } from "./api.ts";
import { parsePlayer, type Player } from "./progress.ts";
import { today } from "./game.ts";
import { action } from "./views.ts";
import { esc } from "./challenges.ts";

export const api = backupApi(
  import.meta.env.VITE_SUPABASE_URL || "",
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || "",
);

type Panel = (title: string, html: string, cls?: string) => void;
const submit = (a: string, t: string) => action(a, t, 0, "primary");

const googleIcon = `<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.9c1.7-1.57 2.7-3.88 2.7-6.62z"/><path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.9-2.26c-.81.54-1.84.86-3.06.86-2.35 0-4.34-1.59-5.05-3.72H.96v2.33A9 9 0 0 0 9 18z"/><path fill="#FBBC05" d="M3.95 10.7a5.4 5.4 0 0 1 0-3.4V4.97H.96a9 9 0 0 0 0 8.06l2.99-2.33z"/><path fill="#EA4335" d="M9 3.58c1.32 0 2.51.45 3.44 1.35l2.58-2.58C13.46.89 11.43 0 9 0A9 9 0 0 0 .96 4.97L3.95 7.3C4.66 5.17 6.65 3.58 9 3.58z"/></svg>`;

function exportLocal(p: Player) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(p)], { type: "application/json" }),
  );
  link.download = "WitLap-progress.json";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

export function accounts(
  sheet: HTMLElement,
  panel: Panel,
  player: () => Player,
  replace: (p: Player) => void,
  canJoin: boolean,
  onSignedInBooks?: () => void,
) {
  let cache: ReturnType<typeof parsePlayer> | undefined,
    rev: string | undefined,
    plus = false,
    intent = false,
    oauthIntent: OAuthIntent = "account",
    waitingForAuth: (() => void) | undefined;

  const local = `<div class="compact"><h3>On this device</h3><p>Keep a private copy of your answers and progress. Your writing is never included.</p><div class="fileline">${action("export", "Export file")}${action("import", "Import file")}<input id="pickFile" type="file" accept=".json,application/json" hidden></div></div>`;
  const show = (title: string, b: string) => panel(title, b, "account");

  const checkingSession = (then: () => void) => {
    waitingForAuth = then;
    show(
      "Checking session…",
      '<p id="authPending" role="status">Restoring your account…</p>',
    );
  };

  const signInForm = () => {
    const purpose =
      oauthIntent === "interest"
        ? "Record interest in Plus at ₹149/month. No charge or marketing email."
        : oauthIntent === "books"
          ? "Check your book access. Your local lap stays on this device."
          : "Save or restore a copy across devices. You choose when to upload.";
    show(
      "Sign in to WitLap",
      `<div class="authHero"><img src="/pip.webp" class="authPip" width="60" height="60" alt=""><p>${purpose}</p></div>
<form id="googleAuth"><label class="agree"><input id="ageCheck" required type="checkbox">I’m 18 or older. Use my Google account for WitLap.</label><button type="submit" class="googleBtn">${googleIcon}<span>Continue with Google</span></button></form>
${action("close", "Continue as guest", 0, "link")}
<p class="fine">Google and Supabase handle sign-in. Your session stays signed in on this browser until you sign out or it expires. Your local progress stays on this device.</p>`,
    );
  };

  async function busy(fn: (current: () => boolean) => Promise<void>) {
    show(
      "Working…",
      '<p id="pending" role="status">Connecting to Supabase…</p>',
    );
    const box = sheet.querySelector("#pending"),
      current = () => !!box?.isConnected && !!sheet.closest("dialog[open]");
    try {
      await fn(current);
    } catch (e) {
      if (current())
        show(
          "Couldn’t complete that",
          `<p>${e instanceof SyncError ? esc(e.message) : "Check your connection and refresh the backup status before retrying."}</p>${action("account", "Refresh status")}${api.signedIn ? action("logout", "Sign out") : action("signin", "Sign in again")}`,
        );
    }
  }

  function preview(data: unknown, cloud = false) {
    try {
      cache = parsePlayer(data, today());
      if (cache.lap.day > today() + 1) throw Error();
      show(
        "Replace local progress?",
        `<p>The ${cloud ? "cloud backup" : "file"} contains ${cache.history.length} saved laps and ${cache.sessions?.length || 0} practice exercises. Restoring replaces the current game and history on this device.</p><p>Export a copy first if you want to keep both.</p>${action("export", "Export current file")}${submit("apply", "Replace local progress")}${action("account", "Cancel", 0, "link")}`,
      );
    } catch {
      cache = undefined;
      show(
        "Cannot restore",
        "<p>Choose a compatible WitLap file. Your local progress is unchanged.</p>" +
          action("account", "Back"),
      );
    }
  }

  function dashboard() {
    cache = undefined;
    rev = undefined;
    if (api.enabled && !api.ready) {
      checkingSession(dashboard);
      return;
    }
    if (!api.enabled || !api.signedIn) {
      show(
        "Save or restore",
        local +
          (api.enabled
            ? submit("signin", "Sign in with Google")
            : '<p class="fine">This edition stores progress locally. Use a file to move it to another device.</p>'),
      );
      return;
    }
    void busy(async (current) => {
      const [row, s] = await Promise.all([api.get(), api.interested()]);
      if (!current()) return;
      rev = row?.revision;
      plus = s;
      const when = row ? new Date(row.saved_at).toLocaleString("en-IN") : "";
      show(
        "Your account",
        `<p>${esc(api.address || "Signed in with Google")}</p>${intent ? "<p>Choose “Record Plus interest” below to confirm. No charge.</p>" : ""}<div class="compact"><h3>Manual cloud backup</h3><p>${rev ? "Last saved " + esc(when) : "No cloud copy yet."}</p>
 ${submit("savecloud", rev ? "Update backup" : "Create backup")}
 ${rev ? action("restorecloud", "Restore to this device") + action("deletecloud", "Delete backup", 0, "link danger") : ""}</div>
 <div class="compact"><h3>WitLap Plus · ₹149/month</h3><p>${plus ? "Your interest is recorded." : "Register interest in this price with your account."} No payment or subscription.</p>${action("signal", plus ? "Withdraw interest" : "Record Plus interest")}</div>
 ${local}${action("logout", "Sign out", 0, "link")}`,
      );
      intent = false;
    });
  }

  sheet.addEventListener("submit", (e) => {
    const f = e.target as HTMLFormElement;
    if (f.id !== "googleAuth") return;
    e.preventDefault();
    const age = f.querySelector<HTMLInputElement>("#ageCheck");
    if (!age?.checked) {
      age?.reportValidity();
      return;
    }
    void busy(async (current) => {
      await api.signInWithGoogle(oauthIntent, true);
      if (current())
        show(
          "Opening Google…",
          '<p role="status">Redirecting to Google sign-in…</p>',
        );
    });
  });

  sheet.addEventListener("change", async (e) => {
    const f = e.target as HTMLInputElement;
    if (f.id !== "pickFile" || !f.files?.length) return;
    let data;
    try {
      if (f.files[0].size <= 65536) data = JSON.parse(await f.files[0].text());
    } catch {
      /* invalid file */
    }
    if (f.isConnected) preview(data);
  });

  const handle = (a: string) => {
    switch (a) {
      case "account":
        intent = false;
        oauthIntent = "account";
        dashboard();
        break;
      case "interest":
        intent = true;
        oauthIntent = "interest";
        if (api.enabled && !api.ready) {
          checkingSession(() => {
            if (api.signedIn) dashboard();
            else signInForm();
          });
        } else if (api.signedIn) dashboard();
        else if (api.enabled) signInForm();
        else
          show(
            "Would Plus be useful?",
            `<p>Plus is still being planned. This edition doesn’t record a vote. Tell us which weekly pack would be worth ₹149/month to you.</p>${submit("feedback", "Share feedback")}${canJoin ? action("join", "Get beta updates") : ""}`,
          );
        break;
      case "signin":
        signInForm();
        break;
      case "signinBooks":
        oauthIntent = "books";
        if (api.enabled && !api.ready) {
          checkingSession(() => {
            if (api.signedIn) onSignedInBooks?.();
            else signInForm();
          });
        } else signInForm();
        break;
      case "logout":
        void busy(async (current) => {
          try {
            await api.logout();
          } finally {
            if (current()) dashboard();
          }
        });
        break;
      case "export":
        exportLocal(player());
        break;
      case "import":
        sheet.querySelector<HTMLInputElement>("#pickFile")?.click();
        break;
      case "apply":
        if (cache) {
          replace(cache);
          cache = undefined;
        }
        break;
      case "signal":
        void busy(async (current) => {
          await api.signal(!plus);
          if (current()) dashboard();
        });
        break;
      case "restorecloud":
        void busy(async (current) => {
          const row = await api.get();
          if (current()) preview(row?.payload, true);
        });
        break;
      case "savecloud":
        show(
          "Save this device?",
          `<p>This will ${rev ? "replace your existing cloud copy with" : "save"} your current lap, answer history, practice ratings, focus counts and cue in Supabase. No writing is uploaded.</p>${submit("confirmSave", "Save to cloud")}${action("account", "Cancel", 0, "link")}`,
        );
        break;
      case "confirmSave":
        void busy(async (current) => {
          await api.save(parsePlayer(player(), today()), rev);
          if (current()) dashboard();
        });
        break;
      case "deletecloud":
        show(
          "Delete the cloud copy?",
          `<p>Your account and local progress will remain. This backup cannot be recovered.</p>${submit("confirmDelete", "Delete cloud copy")}${action("account", "Cancel", 0, "link")}`,
        );
        break;
      case "confirmDelete":
        if (rev)
          void busy(async (current) => {
            await api.remove(rev!);
            if (current()) dashboard();
          });
        break;
      default:
        return false;
    }
    return true;
  };

  async function resumeOAuth() {
    if (!api.enabled) return;
    const outcome = await api.initializeAuth();
    if (outcome.status === "restored" || outcome.status === "none") {
      if (waitingForAuth && sheet.querySelector("#authPending")?.isConnected) {
        const next = waitingForAuth;
        waitingForAuth = undefined;
        next();
      } else waitingForAuth = undefined;
      return;
    }
    waitingForAuth = undefined;
    oauthIntent = outcome.intent;
    if (outcome.status === "signed_in") {
      intent = outcome.intent === "interest";
      if (outcome.intent === "books" && onSignedInBooks) {
        onSignedInBooks();
        return;
      }
      dashboard();
      return;
    }
    show(
      outcome.status === "cancelled" ? "Sign-in cancelled" : "Couldn’t sign in",
      `<p>${esc(outcome.message)}</p>${submit("signin", "Try again")}${action("close", "Continue as guest", 0, "link")}`,
    );
  }

  return Object.assign(handle, { resumeOAuth });
}
