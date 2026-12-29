// Single source of truth for canonical public URL and share metadata.
const DEFAULT_SITE_URL = "https://witlap.pusprajsharma314.workers.dev";

function normalizeSiteUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === "https:" &&
      parsed.pathname === "/" &&
      !parsed.search &&
      !parsed.hash
    ) {
      return parsed.origin;
    }
  } catch {
    /* fall through to default */
  }
  return DEFAULT_SITE_URL;
}

export const publicSiteUrl = normalizeSiteUrl(
  import.meta.env.VITE_PUBLIC_SITE_URL || DEFAULT_SITE_URL,
);
export const shareURL = publicSiteUrl + "/";
export const publicSiteHost = new URL(publicSiteUrl).host;
