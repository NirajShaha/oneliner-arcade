"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Gamepad2, LayoutDashboard, LogOut, UserRound } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

export function SiteHeader() {
  const router = useRouter();
  const { data: session, isPending } = authClient.useSession();

  async function signOut() {
    await authClient.signOut();
    toast.success("Signed out");
    router.push("/");
    router.refresh();
  }

  return (
    <header className="sticky top-0 z-40 border-b border-border/80 bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <Link href="/" className="group flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-primary/60 bg-primary font-mono text-sm font-bold text-primary-foreground shadow-[3px_3px_0_#ff5a36]">
            1L
          </span>
          <span className="font-display text-base font-semibold tracking-tight sm:text-lg">
            <span className="hidden sm:inline">ONE LINE </span>
            <span className="text-primary">ARCADE</span>
          </span>
        </Link>

        <nav
          aria-label="Primary"
          className="hidden items-center gap-5 text-sm text-muted-foreground lg:flex xl:gap-6"
        >
          <Link className="transition hover:text-foreground" href="/#demo">
            Demo
          </Link>
          <Link className="transition hover:text-foreground" href="/gallery">
            Gallery
          </Link>
          <Link className="transition hover:text-foreground" href="/daily">
            Daily
          </Link>
          <Link className="transition hover:text-foreground" href="/#how-it-works">
            How it works
          </Link>
          <Link className="transition hover:text-foreground" href="/#providers">
            Providers
          </Link>
          {session ? (
            <Link className="transition hover:text-foreground" href="/dashboard">
              Dashboard
            </Link>
          ) : null}
        </nav>

        <div className="flex items-center gap-2">
          {isPending ? (
            <div className="h-9 w-24 animate-pulse rounded-lg bg-muted" aria-hidden />
          ) : session ? (
            <>
              <Button asChild size="lg" className="px-3 sm:px-4">
                <Link href="/play">
                  <Gamepad2 className="size-4" />
                  Play
                </Link>
              </Button>
              <Button
                asChild
                variant="outline"
                size="icon-lg"
                className="lg:hidden"
                aria-label="Dashboard"
              >
                <Link href="/dashboard">
                  <LayoutDashboard className="size-4" />
                </Link>
              </Button>
              <Button asChild variant="ghost" size="lg" className="hidden sm:inline-flex">
                <Link href="/account">
                  <UserRound className="size-4" />
                  <span className="max-w-28 truncate">{session.user.name}</span>
                </Link>
              </Button>
              <Button
                variant="outline"
                size="icon-lg"
                aria-label="Sign out"
                onClick={() => void signOut()}
              >
                <LogOut className="size-4" />
              </Button>
            </>
          ) : (
            <>
              <Button asChild variant="ghost" size="lg" className="px-3 sm:px-4">
                <Link href="/login">Sign in</Link>
              </Button>
              <Button asChild size="lg" className="px-3 sm:px-4">
                <Link href="/register">
                  <span className="sm:hidden">Start</span>
                  <span className="hidden sm:inline">Start playing</span>
                </Link>
              </Button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
