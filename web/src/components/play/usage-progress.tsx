import { AlertTriangle, Ban, Gauge } from "lucide-react";

import type { UsageMetric, UsageSummary } from "@/lib/arcade-api";
import { cn } from "@/lib/utils";

const METRICS: Array<{
  key: UsageMetric;
  label: string;
  used: (summary: UsageSummary) => number;
  limit: (summary: UsageSummary) => number | null;
}> = [
  {
    key: "monthly_tokens",
    label: "Monthly tokens",
    used: (summary) => summary.usage.monthly_tokens,
    limit: (summary) => summary.limits.monthly_token_limit,
  },
  {
    key: "daily_generations",
    label: "Generations today",
    used: (summary) => summary.usage.daily_generations,
    limit: (summary) => summary.limits.daily_generation_limit,
  },
  {
    key: "monthly_generations",
    label: "Generations this month",
    used: (summary) => summary.usage.monthly_generations,
    limit: (summary) => summary.limits.monthly_generation_limit,
  },
];

export const USAGE_METRIC_LABELS: Record<UsageMetric, string> = {
  monthly_tokens: "Monthly tokens",
  daily_generations: "Daily generations",
  monthly_generations: "Monthly generations",
};

export function formatUsageNumber(value: number): string {
  const safe = Math.max(0, Math.round(value));
  if (safe >= 1_000_000) {
    return `${(safe / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  }
  if (safe >= 10_000) {
    return `${(safe / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
  }
  return safe.toLocaleString("en-US");
}

export function usagePercent(used: number, limit: number | null): number | null {
  if (limit === null || limit <= 0) return null;
  return Math.min(100, Math.max(0, Math.round((used / limit) * 100)));
}

interface UsageProgressProps {
  summary: UsageSummary | null;
  loading?: boolean;
  className?: string;
}

export function UsageProgress({ summary, loading = false, className }: UsageProgressProps) {
  if (loading && !summary) {
    return (
      <div className={cn("space-y-4", className)} role="status" aria-label="Loading usage">
        <div className="h-5 w-40 animate-pulse rounded bg-muted" />
        {[0, 1, 2].map((item) => (
          <div key={item} className="space-y-2">
            <div className="h-3 w-32 animate-pulse rounded bg-muted" />
            <div className="h-2 w-full animate-pulse rounded-full bg-muted" />
          </div>
        ))}
      </div>
    );
  }

  if (!summary) {
    return (
      <div className={cn("rounded-xl border border-border/70 bg-background/50 p-4", className)}>
        <div className="flex items-center gap-2 font-mono text-[10px] tracking-[0.16em] text-muted-foreground uppercase">
          <Gauge className="size-3.5 text-primary" />
          Usage this period
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          Usage summary is unavailable right now.
        </p>
      </div>
    );
  }

  const { status, alerting, blocked, limits } = summary;
  const statusLabel =
    status === "blocked" ? "Blocked" : status === "alert" ? "Near limit" : "Within limits";
  const statusClass =
    status === "blocked"
      ? "border-destructive/50 bg-destructive/10 text-destructive"
      : status === "alert"
        ? "border-accent/50 bg-accent/10 text-accent"
        : "border-primary/40 bg-primary/10 text-primary";
  const alertPercent = Math.round(limits.alert_threshold * 100);

  return (
    <div className={cn("space-y-4", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-mono text-[10px] tracking-[0.16em] text-muted-foreground uppercase">
          <Gauge className="size-3.5 text-primary" />
          Usage this period
        </div>
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[9px] tracking-[0.12em] uppercase",
            statusClass,
          )}
        >
          {status === "blocked" ? <Ban className="size-3" /> : null}
          {status === "alert" ? <AlertTriangle className="size-3" /> : null}
          {statusLabel}
        </span>
      </div>

      <div className="space-y-3.5">
        {METRICS.map((metric) => {
          const used = metric.used(summary);
          const limit = metric.limit(summary);
          const percent = usagePercent(used, limit);
          const isBlocked = blocked.includes(metric.key);
          const isAlerting = alerting.includes(metric.key);
          const barColor = isBlocked
            ? "var(--destructive)"
            : isAlerting
              ? "var(--accent)"
              : "var(--primary)";
          return (
            <div key={metric.key}>
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="text-muted-foreground">{metric.label}</span>
                <span className="font-mono text-[11px] text-foreground">
                  {formatUsageNumber(used)}
                  <span className="text-muted-foreground">
                    {" "}
                    / {limit === null ? "no limit" : formatUsageNumber(limit)}
                  </span>
                </span>
              </div>
              <div
                role="progressbar"
                aria-label={metric.label}
                aria-valuemin={0}
                aria-valuemax={limit ?? undefined}
                aria-valuenow={limit === null ? undefined : Math.min(used, limit)}
                aria-valuetext={
                  limit === null
                    ? `${used.toLocaleString("en-US")} used, no limit set`
                    : `${used.toLocaleString("en-US")} of ${limit.toLocaleString("en-US")} used`
                }
                className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-muted"
              >
                <div
                  className="h-full rounded-full transition-[width] duration-300"
                  style={{
                    width: percent === null ? "0%" : `${percent}%`,
                    backgroundColor: barColor,
                  }}
                />
              </div>
              {limit === null ? (
                <p className="mt-1 font-mono text-[9px] tracking-[0.08em] text-muted-foreground uppercase">
                  Unlimited · alert at {alertPercent}% once a limit is set
                </p>
              ) : null}
            </div>
          );
        })}
      </div>

      {status === "blocked" ? (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs leading-relaxed text-destructive"
        >
          <Ban className="mt-0.5 size-3.5 shrink-0" />
          Generation is blocked by your limits (
          {blocked.map((metric) => USAGE_METRIC_LABELS[metric]).join(", ")}). Raise or remove
          the limit before generating again.
        </p>
      ) : status === "alert" ? (
        <p
          role="status"
          className="flex items-start gap-2 rounded-xl border border-accent/40 bg-accent/10 p-3 text-xs leading-relaxed text-accent"
        >
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          You have crossed the {alertPercent}% alert line (
          {alerting.map((metric) => USAGE_METRIC_LABELS[metric]).join(", ")}).
        </p>
      ) : (
        <p className="font-mono text-[9px] tracking-[0.08em] text-muted-foreground uppercase">
          Alert at {alertPercent}% · hard stop at 100% · UTC periods
        </p>
      )}
    </div>
  );
}
