import { describe, expect, test } from "bun:test";

import {
  dailyHref,
  dailyLoginHref,
  isValidIsoDate,
  shiftIsoDate,
  utcTodayIso,
} from "../daily-dates";

describe("daily date helpers", () => {
  test("utcTodayIso reads the UTC calendar date", () => {
    expect(utcTodayIso(new Date("2026-12-29T23:59:59Z"))).toBe("2026-12-29");
    expect(utcTodayIso(new Date("2026-12-30T00:00:00Z"))).toBe("2026-12-30");
  });

  test("validates real ISO calendar dates only", () => {
    expect(isValidIsoDate("2026-12-29")).toBe(true);
    expect(isValidIsoDate("2028-02-29")).toBe(true);
    expect(isValidIsoDate("2026-02-29")).toBe(false);
    expect(isValidIsoDate("2026-13-01")).toBe(false);
    expect(isValidIsoDate("2026-12-32")).toBe(false);
    expect(isValidIsoDate("29-12-2026")).toBe(false);
    expect(isValidIsoDate("")).toBe(false);
  });

  test("shifts dates across month, year and leap-day boundaries", () => {
    expect(shiftIsoDate("2026-12-29", -1)).toBe("2026-12-28");
    expect(shiftIsoDate("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftIsoDate("2027-01-01", -1)).toBe("2026-12-31");
    expect(shiftIsoDate("2028-02-28", 1)).toBe("2028-02-29");
    expect(shiftIsoDate("2028-03-01", -1)).toBe("2028-02-29");
  });

  test("builds daily and login hrefs with encoded next targets", () => {
    expect(dailyHref()).toBe("/daily");
    expect(dailyHref("2026-12-28")).toBe("/daily?date=2026-12-28");
    expect(dailyLoginHref()).toBe("/login?next=%2Fdaily");
    expect(dailyLoginHref("2026-12-28")).toBe(
      "/login?next=%2Fdaily%3Fdate%3D2026-12-28",
    );
  });
});
