import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

interface MarqueeProps {
  children: ReactNode;
  label: string;
  className?: string;
  reverse?: boolean;
  slow?: boolean;
}

/**
 * Seamless CSS marquee: two identical groups move left by exactly 50% and loop.
 * The duplicate is hidden from assistive tech; reduced motion lays the first
 * group out as a wrapping, centered row with no animation (see globals.css).
 */
export function Marquee({ children, label, className, reverse = false, slow = false }: MarqueeProps) {
  return (
    <div className={cn("marquee-viewport overflow-hidden", className)} role="group" aria-label={label}>
      <div
        className={cn(
          "marquee-track",
          reverse && "marquee-track--reverse",
          slow && "marquee-track--slow",
        )}
      >
        <div className="marquee-group flex shrink-0 items-center gap-8 pr-8 whitespace-nowrap">
          {children}
        </div>
        <div
          className="marquee-group marquee-duplicate flex shrink-0 items-center gap-8 pr-8 whitespace-nowrap"
          aria-hidden="true"
        >
          {children}
        </div>
      </div>
    </div>
  );
}
