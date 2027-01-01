// Only return the origin that owns the PKCE verifier.
export function callbackUrl(origin: string) {
  const u = new URL(origin);
  if (
    origin !== u.origin ||
    !(
      origin === "https://staging.witlap.tech" ||
      origin === "https://witlap-staging.pusprajsharma314.workers.dev" ||
      (u.protocol === "http:" &&
        ["127.0.0.1", "localhost"].includes(u.hostname))
    )
  )
    throw Error("Unrecognised sign-in origin");
  return origin + "/v5/";
}
