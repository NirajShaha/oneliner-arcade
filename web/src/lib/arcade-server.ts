import type { PublicGameRecord } from "@/lib/arcade-api";

export type PublicGameFetchResult =
  | { status: "ok"; game: PublicGameRecord }
  | { status: "not_found" }
  | { status: "error" };

export function serverApiBaseUrl(): string {
  return (process.env.API_URL ?? "http://localhost:8000").replace(/\/+$/, "");
}

export function absoluteAppUrl(path: string): string {
  const base = (process.env.BETTER_AUTH_URL ?? "http://localhost:3000").replace(/\/+$/, "");
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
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
