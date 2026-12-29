import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { ShareGameView } from "@/components/share/share-game-view";
import { auth } from "@/lib/auth";
import { absoluteAppUrl, fetchPublicGameServer } from "@/lib/arcade-server";

export const dynamic = "force-dynamic";

interface SharePageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: SharePageProps): Promise<Metadata> {
  const { slug } = await params;
  const result = await fetchPublicGameServer(slug);
  if (result.status !== "ok") {
    return {
      title: result.status === "not_found" ? "Game not found" : "OneLine Arcade",
      description: "A tiny playable browser game from OneLine Arcade.",
    };
  }
  const { game } = result;
  const imageUrl = absoluteAppUrl(
    `/g/${encodeURIComponent(game.slug)}/opengraph-image`,
  );
  const description = `${game.tagline} Play free in your browser — no login needed.`;
  return {
    title: game.title,
    description,
    openGraph: {
      title: `${game.title} · OneLine Arcade`,
      description,
      type: "website",
      images: [
        {
          url: imageUrl,
          width: 1200,
          height: 630,
          alt: `${game.title} — a playable browser game on OneLine Arcade`,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: `${game.title} · OneLine Arcade`,
      description,
      images: [imageUrl],
    },
  };
}

export default async function ShareGamePage({ params }: SharePageProps) {
  const { slug } = await params;
  const result = await fetchPublicGameServer(slug);
  if (result.status === "not_found") {
    notFound();
  }
  if (result.status === "error") {
    return (
      <div className="bg-grid flex flex-1 items-center justify-center px-4 py-16">
        <div className="max-w-md rounded-2xl border border-border bg-card p-6 text-center">
          <p className="font-mono text-[10px] tracking-[0.18em] text-primary uppercase">
            OneLine Arcade
          </p>
          <h1 className="mt-2 font-display text-2xl font-semibold">
            This cabinet is taking a quick break.
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            The game service is not reachable right now. Try again in a moment.
          </p>
          <Link
            href="/"
            className="mt-4 inline-flex items-center gap-1.5 text-sm text-primary underline-offset-4 hover:underline"
          >
            <ArrowLeft className="size-3.5" /> Back to arcade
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

  return <ShareGameView game={result.game} signedIn={signedIn} />;
}
