// Accept a request for updates. Never return a row or disclose membership.
export async function handle(
  req: Request,
  env: (name: string) => string | undefined,
  send: typeof fetch,
) {
  const origin = env("APP_ORIGIN"),
    secret = env("TURNSTILE_SECRET_KEY");
  const url = env("SUPABASE_URL"),
    key = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!origin || origin !== req.headers.get("origin"))
    return new Response(null, { status: 403 });
  const headers = {
    "Access-Control-Allow-Origin": origin,
    Vary: "Origin",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type",
    "Cache-Control": "no-store",
  };
  const result = (status: number) =>
    Response.json({ ok: status === 200 }, { status, headers });
  if (req.method === "OPTIONS")
    return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return result(405);
  if (!secret || !url || !key) return result(503);
  if (
    req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    return result(415);
  const limit = 4096;
  if (Number(req.headers.get("content-length")) > limit) return result(413);
  if (!req.body) return result(400);
  let email: string, token: string;
  try {
    const reader = req.body.getReader(),
      decoder = new TextDecoder("utf-8", { fatal: true });
    let size = 0,
      text = "";
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > limit) {
        void reader.cancel();
        return result(413);
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    const data = JSON.parse(text + decoder.decode());
    if (
      data?.consent !== true ||
      typeof data.email !== "string" ||
      typeof data.token !== "string"
    )
      return result(400);
    email = data.email.trim().toLowerCase();
    token = data.token.trim();
    if (
      email.length > 254 ||
      !/^[a-z0-9.!#$%&'*+/=?^_{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email) ||
      !token ||
      token.length > 2048
    )
      return result(400);
  } catch {
    return result(400);
  }
  try {
    const check = await send(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        body: new URLSearchParams({ secret, response: token }),
        signal: AbortSignal.timeout(4500),
      },
    );
    if (!check.ok) return result(503);
    const verdict = await check.json();
    if (
      verdict.success !== true ||
      verdict.action !== "beta" ||
      verdict.hostname !== new URL(origin).hostname
    )
      return result(403);
    const db = await send(url + "/rest/v1/beta_signups?on_conflict=email", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: key,
        Authorization: "Bearer " + key,
        Prefer: "resolution=ignore-duplicates,return=minimal",
      },
      body: JSON.stringify({ email }),
      signal: AbortSignal.timeout(4500),
    });
    await db.body?.cancel();
    return result(db.ok ? 200 : 503);
  } catch {
    return result(503);
  }
}
