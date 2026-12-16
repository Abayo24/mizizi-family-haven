/**
 * Accept only same-origin, absolute in-app paths as post-login destinations, so a crafted
 * `?redirect=` cannot send people to another site (open redirect).
 */
export function safeRedirect(value: unknown, fallback = "/dashboard"): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\"))
    return fallback;
  if ([...trimmed].some((char) => char.charCodeAt(0) < 0x20)) return fallback;
  if (trimmed.startsWith("/auth")) return fallback;
  return trimmed.slice(0, 512);
}

/** Absolute URL of an in-app path, for Supabase email links. */
export function appUrl(path: string) {
  return `${window.location.origin}${path}`;
}
