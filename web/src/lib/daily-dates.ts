const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function utcTodayIso(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

export function shiftIsoDate(iso: string, deltaDays: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return date.toISOString().slice(0, 10);
}

export function dailyHref(date?: string | null): string {
  return date ? `/daily?date=${date}` : "/daily";
}

export function dailyLoginHref(date?: string | null): string {
  const next = date ? `/daily?date=${date}` : "/daily";
  return `/login?next=${encodeURIComponent(next)}`;
}
