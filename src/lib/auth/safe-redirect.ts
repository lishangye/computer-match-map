/**
 * Same-origin relative redirect only: must start with `/` and must not start
 * with `//` (protocol-relative / open redirect). Anything else → fallback.
 */
export function safeRedirectPath(
  value: unknown,
  fallback = "/",
): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return fallback;
  // Block backslash tricks and control chars (iterate — avoid no-control-regex).
  if (trimmed.includes("\\")) return fallback;
  for (let i = 0; i < trimmed.length; i += 1) {
    if (trimmed.charCodeAt(i) < 0x20) return fallback;
  }
  // Reject absolute URLs that somehow start with /
  if (/^\/[a-z][a-z0-9+.-]*:/i.test(trimmed)) return fallback;
  return trimmed;
}
