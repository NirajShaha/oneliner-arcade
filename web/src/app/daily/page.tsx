import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { ArrowLeft, CalendarDays } from "lucide-react";

import { DailyView } from "@/components/daily/daily-view";
import { auth } from "@/lib/auth";
import { fetchDailyServer } from "@/lib/arcade-server";
import { isValidIsoDate, utcTodayIso } from "@/lib/daily-dates";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Daily drop",
  description:
    "One prompt theme every UTC day. Submit a published cabinet, vote for your favourites and climb the daily board.",
};

interface DailyPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function DailyPage({ searchParams }: DailyPageProps) {
  const raw = await searchParams;
  const dateValue = Array.isArray(raw.date) ? raw.date[0] : raw.date;
  const dateParam = typeof dateValue === "string" ? dateValue.trim() : "";
  const invalidDate = dateParam !== "" && !isValidIsoDate(dateParam);
  const result = invalidDate
    ? ({ status: "not_found" } as const)
    : await fetchDailyServer(dateParam || undefined);
  const today = utcTodayIso();

  if (result.status === "not_found") {
    return (
      <div className="bg-grid flex flex-1 items-center justify-center px-4 py-16">
        <div className="max-w-md rounded-2xl border border-border bg-card p-6 text-center">
          <p className="font-mono text-[10px] tracking-[0.18em] text-primary uppercase">
            Daily drop
          </p>
          <h1 className="mt-2 font-display text-2xl font-semibold">
            That daily theme is not available.
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Themes only exist from today backwards — a new one opens at 00:00 UTC.
          </p>
          <Link
            href="/daily"
            className="mt-4 inline-flex items-center gap-1.5 text-sm text-primary underline-offset-4 hover:underline"
          >
            <ArrowLeft className="size-3.5" /> Open today&apos;s board
          </Link>
        </div>
      </div>
    );
  }

  if (result.status === "error") {
    return (
      <div className="bg-grid flex flex-1 items-center justify-center px-4 py-16">
        <div className="max-w-md rounded-2xl border border-border bg-card p-6 text-center">
          <p className="font-mono text-[10px] tracking-[0.18em] text-primary uppercase">
            Daily drop
          </p>
          <h1 className="mt-2 flex items-center justify-center gap-2 font-display text-2xl font-semibold">
            <CalendarDays className="size-5 text-primary" /> The daily board is taking a
            quick break.
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            We could not reach the game service right now. Try again in a moment.
          </p>
          <Link
            href="/daily"
            className="mt-4 inline-flex items-center gap-1.5 text-sm text-primary underline-offset-4 hover:underline"
          >
            <ArrowLeft className="size-3.5" /> Reload the daily board
          </Link>
        </div>
      </div>
    );
  }

  let signedIn = false;
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    signedIn = Boolean(session);
  } catch {
    signedIn = false;
  }

  return (
    <DailyView
      key={result.board.date}
      board={result.board}
      signedIn={signedIn}
      today={today}
    />
  );
}
