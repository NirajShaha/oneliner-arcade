import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="border-t border-border/80 bg-[#060608]">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-8 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
        <p className="font-mono uppercase tracking-[0.18em]">
          OneLine Arcade · Project 03 · $0 local build
        </p>
        <nav
          aria-label="Footer"
          className="flex flex-wrap items-center gap-x-4 gap-y-2"
        >
          <Link className="transition hover:text-foreground" href="/gallery">
            Gallery
          </Link>
          <Link className="transition hover:text-foreground" href="/daily">
            Daily drop
          </Link>
          <Link className="transition hover:text-foreground" href="/login">
            Sign in
          </Link>
          <Link className="transition hover:text-foreground" href="/register">
            Create account
          </Link>
          <span className="font-mono">Type it. Play it. Share it.</span>
        </nav>
      </div>
    </footer>
  );
}
