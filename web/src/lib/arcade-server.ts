import type {
  DailyThemeResponse,
  GalleryResponse,
  LeaderboardResponse,
  PublicGameRecord,
} from "@/lib/arcade-api";

export type PublicGameFetchResult =
  | { status: "ok"; game: PublicGameRecord }
  | { status: "not_found" }
  | { status: "error" };

export type GalleryFetchResult =
  | { status: "ok"; data: GalleryResponse }
  | { status: "error" };

export type LeaderboardFetchResult =
  | { status: "ok"; data: LeaderboardResponse }
  | { status: "error" };

export type DailyFetchResult =
  | { status: "ok"; board: DailyThemeResponse }
  | { status: "not_found" }
  | { status: "error" };

export interface GalleryServerQuery {
  template?: string | null;
  q?: string | null;
  sort?: string | null;
  page?: number | null;
  pageSize?: number | null;
}

export interface LeaderboardServerQuery {
  page?: number | null;
  pageSize?: number | null;
}

export function serverApiBaseUrl(): string {
  return (process.env.API_URL ?? "http://localhost:8000").replace(/\/+$/, "");
}

export function absoluteAppUrl(path: string): string {
  const base = (process.env.BETTER_AUTH_URL ?? "http://localhost:3000").replace(/\/+$/, "");
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

function serverQuery(
  params: Record<string, string | number | null | undefined>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

/** Fetch a public share game from the FastAPI service for server rendering/OG. */
export async function fetchPublicGameServer(
  slug: string,
): Promise<PublicGameFetchResult> {
  try {
    const response = await fetch(
      `${serverApiBaseUrl()}/api/share/games/${encodeURIComponent(slug)}`,
      { cache: "no-store" },
    );
    if (response.status === 404) return { status: "not_found" };
    if (!response.ok) return { status: "error" };
    const data = (await response.json()) as PublicGameRecord;
    return { status: "ok", game: data };
  } catch {
    return { status: "error" };
  }
}

/** Fetch the public gallery list (filters/search/sort/pagination). */
export async function fetchGalleryServer(
  query: GalleryServerQuery = {},
): Promise<GalleryFetchResult> {
  const suffix = serverQuery({
    page: query.page,
    page_size: query.pageSize,
    template: query.template,
    sort: query.sort,
    q: query.q,
  });
  try {
    const response = await fetch(`${serverApiBaseUrl()}/api/gallery${suffix}`, {
      cache: "no-store",
    });
    if (!response.ok) return { status: "error" };
    const data = (await response.json()) as GalleryResponse;
    return { status: "ok", data };
  } catch {
    return { status: "error" };
  }
}

/** Fetch the public leaderboard page. */
export async function fetchLeaderboardServer(
  query: LeaderboardServerQuery = {},
): Promise<LeaderboardFetchResult> {
  const suffix = serverQuery({
    page: query.page,
    page_size: query.pageSize,
  });
  try {
    const response = await fetch(`${serverApiBaseUrl()}/api/leaderboard${suffix}`, {
      cache: "no-store",
    });
    if (!response.ok) return { status: "error" };
    const data = (await response.json()) as LeaderboardResponse;
    return { status: "ok", data };
  } catch {
    return { status: "error" };
  }
}

/** Fetch today's daily board (or a past date's board). */
export async function fetchDailyServer(
  date?: string | null,
): Promise<DailyFetchResult> {
  const path = date ? `/api/daily/${encodeURIComponent(date)}` : "/api/daily";
  try {
    const response = await fetch(`${serverApiBaseUrl()}${path}`, {
      cache: "no-store",
    });
    if (response.status === 404 || response.status === 422) {
      return { status: "not_found" };
    }
    if (!response.ok) return { status: "error" };
    const board = (await response.json()) as DailyThemeResponse;
    return { status: "ok", board };
  } catch {
    return { status: "error" };
  }
}
