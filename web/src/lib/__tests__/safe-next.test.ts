import { describe, expect, test } from "bun:test";

import { safeNextPath } from "../safe-next";

describe("safeNextPath", () => {
  test("keeps local paths with queries", () => {
    expect(safeNextPath("/play")).toBe("/play");
    expect(safeNextPath("/play?prompt=hello%20world")).toBe("/play?prompt=hello%20world");
    expect(safeNextPath("/account?tab=usage", "/play")).toBe("/account?tab=usage");
    expect(safeNextPath(["/play", "/account"])).toBe("/play");
  });

  test("falls back for missing or unsafe values", () => {
    expect(safeNextPath(undefined)).toBe("/account");
    expect(safeNextPath(null, "/play")).toBe("/play");
    expect(safeNextPath("")).toBe("/account");
    expect(safeNextPath("   ")).toBe("/account");
    expect(safeNextPath("https://evil.example/play")).toBe("/account");
    expect(safeNextPath("//evil.example/play")).toBe("/account");
    expect(safeNextPath("/\\evil")).toBe("/account");
    expect(safeNextPath("play")).toBe("/account");
    expect(safeNextPath("/play\nSet-Cookie: x")).toBe("/account");
    expect(safeNextPath("/play\u0000")).toBe("/account");
    expect(safeNextPath(`/${"a".repeat(600)}`)).toBe("/account");
  });

  test("does not loop back into auth pages", () => {
    expect(safeNextPath("/login")).toBe("/account");
    expect(safeNextPath("/login?next=/play")).toBe("/account");
    expect(safeNextPath("/login/verify")).toBe("/account");
    expect(safeNextPath("/register")).toBe("/account");
    expect(safeNextPath("/register?prompt=hi")).toBe("/account");
    expect(safeNextPath("/register/verify")).toBe("/account");
    expect(safeNextPath("/login", "/play")).toBe("/play");
  });

  test("trims surrounding whitespace before validating", () => {
    expect(safeNextPath("  /play?prompt=cats  ")).toBe("/play?prompt=cats");
    expect(safeNextPath([" /account ", "/play"])).toBe("/account");
  });
});
