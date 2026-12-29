import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { EngineBench } from "@/components/game/engine-bench";

export const metadata: Metadata = {
  title: "Engine bench",
  description:
    "Internal preview for the fixed Canvas 2D game engine: Catcher, Runner, Whack and Match.",
  robots: { index: false, follow: false },
};

export default function EnginePage() {
  return (
    <div className="flex-1 bg-background">
      <div className="mx-auto max-w-6xl px-4 pt-5 sm:px-6 lg:px-8">
        <Link
          href="/"
          className="inline-flex items-center gap-2 font-mono text-[10px] tracking-[0.16em] text-muted-foreground uppercase transition hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" />
          Back to landing
        </Link>
      </div>
      <EngineBench />
    </div>
  );
}
