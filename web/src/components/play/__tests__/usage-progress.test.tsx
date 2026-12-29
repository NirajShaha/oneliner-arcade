import { describe, expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";

import type { UsageSummary } from "@/lib/arcade-api";
import {
  UsageProgress,
  formatUsageNumber,
  usagePercent,
} from "../usage-progress";

function summary(overrides: Partial<UsageSummary> = {}): UsageSummary {
  return {
    as_of: "2026-12-29T12:00:00Z",
    day_start: "2026-12-29T00:00:00Z",
    month_start: "2026-12-01T00:00:00Z",
    timezone: "UTC",
    usage: {
      daily_generations: 2,
      monthly_generations: 4,
      monthly_input_tokens: 1000,
      monthly_output_tokens: 500,
      monthly_tokens: 1500,
    },
    limits: {
      monthly_token_limit: 10000,
      daily_generation_limit: 10,
      monthly_generation_limit: 100,
      alert_threshold: 0.8,
      updated_at: null,
    },
    ratios: {
      monthly_tokens: 0.15,
      daily_generations: 0.2,
      monthly_generations: 0.04,
    },
    alerting: [],
    blocked: [],
    status: "ok",
    alerts: [],
    ...overrides,
  };
}

describe("formatUsageNumber and usagePercent", () => {
  test("formats small and large counts compactly", () => {
    expect(formatUsageNumber(0)).toBe("0");
    expect(formatUsageNumber(950)).toBe("950");
    expect(formatUsageNumber(1500)).toBe("1,500");
    expect(formatUsageNumber(9999)).toBe("9,999");
    expect(formatUsageNumber(10000)).toBe("10k");
    expect(formatUsageNumber(12345)).toBe("12.3k");
    expect(formatUsageNumber(1000000)).toBe("1M");
    expect(formatUsageNumber(2500000)).toBe("2.5M");
    expect(formatUsageNumber(-10)).toBe("0");
  });

  test("clamps percent to 0-100 and returns null for unlimited", () => {
    expect(usagePercent(50, 200)).toBe(25);
    expect(usagePercent(300, 200)).toBe(100);
    expect(usagePercent(0, 200)).toBe(0);
    expect(usagePercent(5, null)).toBeNull();
    expect(usagePercent(5, 0)).toBeNull();
  });
});

describe("UsageProgress", () => {
  test("renders a loading skeleton", () => {
    render(<UsageProgress summary={null} loading />);
    expect(screen.getByLabelText("Loading usage")).toBeTruthy();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  test("renders an unavailable message without a summary", () => {
    render(<UsageProgress summary={null} />);
    expect(screen.getByText("Usage summary is unavailable right now.")).toBeTruthy();
    expect(screen.getByText("Usage this period")).toBeTruthy();
  });

  test("renders ok status with three bars, values and widths", () => {
    render(<UsageProgress summary={summary()} />);
    expect(screen.getByText("Within limits")).toBeTruthy();
    expect(screen.getByText("Usage this period")).toBeTruthy();

    const tokens = screen.getByRole("progressbar", { name: "Monthly tokens" });
    expect(tokens.getAttribute("aria-valuenow")).toBe("1500");
    expect(tokens.getAttribute("aria-valuemax")).toBe("10000");
    expect(tokens.getAttribute("aria-valuetext")).toBe("1,500 of 10,000 used");
    expect(tokens.firstElementChild?.getAttribute("style")).toContain("width: 15%");
    expect(tokens.firstElementChild?.getAttribute("style")).toContain("var(--primary)");

    const daily = screen.getByRole("progressbar", { name: "Generations today" });
    expect(daily.getAttribute("aria-valuenow")).toBe("2");
    expect(daily.firstElementChild?.getAttribute("style")).toContain("width: 20%");

    const monthly = screen.getByRole("progressbar", { name: "Generations this month" });
    expect(monthly.getAttribute("aria-valuenow")).toBe("4");
    expect(monthly.firstElementChild?.getAttribute("style")).toContain("width: 4%");

    expect(screen.getByText(/Alert at 80% · hard stop at 100% · UTC periods/)).toBeTruthy();
  });

  test("handles unlimited metrics without a progress percentage", () => {
    const data = summary({
      limits: {
        monthly_token_limit: null,
        daily_generation_limit: 10,
        monthly_generation_limit: null,
        alert_threshold: 0.75,
        updated_at: null,
      },
      ratios: { monthly_tokens: null, daily_generations: 0.2, monthly_generations: null },
    });
    render(<UsageProgress summary={data} />);
    const tokens = screen.getByRole("progressbar", { name: "Monthly tokens" });
    expect(tokens.getAttribute("aria-valuenow")).toBeNull();
    expect(tokens.getAttribute("aria-valuetext")).toBe("1,500 used, no limit set");
    expect(tokens.firstElementChild?.getAttribute("style")).toContain("width: 0%");
    expect(screen.getAllByText(/Unlimited · alert at 75% once a limit is set/)).toHaveLength(2);
  });

  test("shows an alert status and warning when crossing the threshold", () => {
    const data = summary({
      status: "alert",
      alerting: ["monthly_tokens"],
      usage: {
        daily_generations: 2,
        monthly_generations: 4,
        monthly_input_tokens: 7000,
        monthly_output_tokens: 1500,
        monthly_tokens: 8500,
      },
      ratios: { monthly_tokens: 0.85, daily_generations: 0.2, monthly_generations: 0.04 },
    });
    render(<UsageProgress summary={data} />);
    expect(screen.getByText("Near limit")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("80% alert line");
    expect(screen.getByRole("status").textContent).toContain("Monthly tokens");
    const tokens = screen.getByRole("progressbar", { name: "Monthly tokens" });
    expect(tokens.firstElementChild?.getAttribute("style")).toContain("width: 85%");
    expect(tokens.firstElementChild?.getAttribute("style")).toContain("var(--accent)");
  });

  test("shows a blocked status with danger bars and an alert", () => {
    const data = summary({
      status: "blocked",
      blocked: ["daily_generations"],
      usage: {
        daily_generations: 10,
        monthly_generations: 10,
        monthly_input_tokens: 1000,
        monthly_output_tokens: 500,
        monthly_tokens: 1500,
      },
      limits: {
        monthly_token_limit: 10000,
        daily_generation_limit: 10,
        monthly_generation_limit: 100,
        alert_threshold: 0.8,
        updated_at: null,
      },
      ratios: { monthly_tokens: 0.15, daily_generations: 1, monthly_generations: 0.1 },
    });
    render(<UsageProgress summary={data} />);
    expect(screen.getByText("Blocked")).toBeTruthy();
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Generation is blocked by your limits (Daily generations)");
    const daily = screen.getByRole("progressbar", { name: "Generations today" });
    expect(daily.firstElementChild?.getAttribute("style")).toContain("width: 100%");
    expect(daily.firstElementChild?.getAttribute("style")).toContain("var(--destructive)");
  });
});
