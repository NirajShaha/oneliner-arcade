import { describe, expect, test } from "bun:test";

import { galleryHref, parseGalleryParams } from "../gallery-query";

describe("gallery query helpers", () => {
  test("parses defaults for empty or invalid search params", () => {
    expect(parseGalleryParams({})).toEqual({
      template: null,
      q: "",
      sort: "newest",
      page: 1,
    });
    expect(
      parseGalleryParams({
        template: "bogus",
        q: ["  chai  ", "ignored"],
        sort: "hot",
        page: "0",
      }),
    ).toEqual({ template: null, q: "chai", sort: "newest", page: 1 });
    expect(parseGalleryParams({ page: "abc" }).page).toBe(1);
    expect(parseGalleryParams({ page: "3" }).page).toBe(3);
    expect(parseGalleryParams({ q: ` ${"x".repeat(80)} ` }).q).toHaveLength(60);
  });

  test("parses valid template, sort and query", () => {
    expect(
      parseGalleryParams({
        template: "runner",
        q: "  auto rickshaw ",
        sort: "plays",
        page: "2",
      }),
    ).toEqual({
      template: "runner",
      q: "auto rickshaw",
      sort: "plays",
      page: 2,
    });
    expect(parseGalleryParams({ template: ["whack", "match"] }).template).toBe(
      "whack",
    );
  });

  test("builds clean hrefs preserving filters and omitting defaults", () => {
    expect(galleryHref({})).toBe("/gallery");
    expect(
      galleryHref({ template: null, q: "", sort: "newest", page: 1 }),
    ).toBe("/gallery");
    expect(
      galleryHref({ template: "catcher", q: " samosas ", sort: "top", page: 2 }),
    ).toBe("/gallery?template=catcher&q=samosas&sort=top&page=2");
    expect(galleryHref({ q: "chai & toast", sort: "plays" })).toBe(
      "/gallery?q=chai+%26+toast&sort=plays",
    );
  });
});
