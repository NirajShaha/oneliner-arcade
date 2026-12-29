/**
 * Keep post-auth redirects local. Only same-origin paths like /play or
 * /account?tab=usage are allowed; absolute URLs, protocol-relative URLs,
 * backslashes and control characters fall back to the default page.
 */
export function safeNextPath(
  value: string | string[] | null | undefined,
  fallback = "/account",
): string {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== "string") return fallback;
  const candidate = raw.trim();
  if (!candidate || candidate.length > 512) return fallback;
  if (!candidate.startsWith("/") || candidate.startsWith("//")) return fallback;
  if (candidate.includes("\\")) return fallback;
  if (/[\u0000-\u001f\u007f]/.test(candidate)) return fallback;
  if (candidate === "/login" || candidate.startsWith("/login?") || candidate.startsWith("/login/")) {
    return fallback;
  }
  if (
    candidate === "/register" ||
    candidate.startsWith("/register?") ||
    candidate.startsWith("/register/")
  ) {
    return fallback;
  }
  return candidate;
}
