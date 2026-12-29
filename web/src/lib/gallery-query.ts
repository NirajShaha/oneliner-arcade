import type { GameTemplate } from "@/game/spec";
import type { GallerySort } from "@/lib/arcade-api";

export const GALLERY_TEMPLATES: GameTemplate[] = [
  "catcher",
  "runner",
  "whack",
  "match",
];
export const GALLERY_SORTS: GallerySort[] = ["newest", "top", "plays"];
export const GALLERY_PAGE_SIZE = 12;

export interface GalleryParams {
  template: GameTemplate | null;
  q: string;
  sort: GallerySort;
  page: number;
}

function single(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function parseGalleryParams(
  raw: Record<string, string | string[] | undefined>,
): GalleryParams {
  const templateRaw = single(raw.template)?.trim() ?? "";
  const template = (GALLERY_TEMPLATES as string[]).includes(templateRaw)
    ? (templateRaw as GameTemplate)
    : null;
  const q = (single(raw.q) ?? "").trim().slice(0, 60);
  const sortRaw = single(raw.sort)?.trim() ?? "";
  const sort = (GALLERY_SORTS as string[]).includes(sortRaw)
    ? (sortRaw as GallerySort)
    : "newest";
  const pageRaw = Number.parseInt(single(raw.page) ?? "", 10);
  const page = Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1;
  return { template, q, sort, page };
}

export function galleryHref(params: Partial<GalleryParams>): string {
  const search = new URLSearchParams();
  if (params.template) search.set("template", params.template);
  const q = params.q?.trim();
  if (q) search.set("q", q);
  if (params.sort && params.sort !== "newest") search.set("sort", params.sort);
  if (params.page && params.page > 1) search.set("page", String(params.page));
  const query = search.toString();
  return query ? `/gallery?${query}` : "/gallery";
}
