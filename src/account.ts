import { backupApi, SyncError } from "./api.ts";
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
) {
  let pending = "",
    cache: ReturnType<typeof parsePlayer> | undefined,
    rev: string | undefined,
    plus = false,
    intent = false;
  const local = `<div class="compact"><h3>On this device</h3><p>Keep a private copy of your answers and progress. Your writing is never included.</p><div class="fileline">${action("export", "Export file")}${action("import", "Import file")}<input id="pickFile" type="file" accept=".json,application/json" hidden></div></div>`;
  const show = (title: string, b: string) => panel(title, b, "account");
  const emailForm = () =>
    show(
      "Sign in by email",
      `<p>${intent ? "Record interest in Plus at ₹149/month. No charge or marketing email." : "Save or restore a copy across devices. You choose when to upload."}</p><form id="sendOTP"><label>Email<input required type="email" maxlength="254" autocomplete="email" value="${esc(pending)}"></label><label class="agree"><input required type="checkbox">I’m 18 or older. Use my email for a WitLap account.</label><button class="primary">Email me a code</button></form><p class="fine">Supabase handles sign-in. The session ends here on refresh. Your local progress remains on this device.</p>`,
    );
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
    if (!api.enabled || !api.signedIn) {
      show(
        "Save or restore",
        local +
          (api.enabled
            ? submit("signin", "Sign in for cloud backup")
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
        `<p>${esc(api.address)}</p>${intent ? "<p>Choose “Record Plus interest” below to confirm. No charge.</p>" : ""}<div class="compact"><h3>Manual cloud backup</h3><p>${rev ? "Last saved " + esc(when) : "No cloud copy yet."}</p>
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
    if (f.id !== "sendOTP" && f.id !== "verifyOTP") return;
    e.preventDefault();
    const value = f.querySelector("input")!.value.trim();
    if (f.id === "sendOTP") {
      pending = value;
      void busy(async (current) => {
        await api.request(value);
        if (current())
          show(
            "Check your email",
            `<p>Enter the code sent to ${esc(value)}.</p><form id="verifyOTP"><label>Email code<input inputmode="numeric" pattern="[0-9]{6,10}" autocomplete="one-time-code" required maxlength="10"></label><button class="primary">Verify code</button></form>${action("signin", "Change email or resend", 0, "link")}`,
          );
      });
    } else
      void busy(async (current) => {
        await api.login(pending, value);
        pending = "";
        if (current()) dashboard();
        else await api.logout();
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
  return (a: string) => {
    switch (a) {
      case "account":
        intent = false;
        dashboard();
        break;
      case "interest":
        intent = true;
        if (api.signedIn) dashboard();
        else if (api.enabled) emailForm();
        else
          show(
            "Would Plus be useful?",
            `<p>Plus is still being planned. This edition doesn’t record a vote. Tell us which weekly pack would be worth ₹149/month to you.</p>${submit("feedback", "Share feedback")}${canJoin ? action("join", "Get beta updates") : ""}`,
          );
        break;
      case "signin":
        emailForm();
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
}
