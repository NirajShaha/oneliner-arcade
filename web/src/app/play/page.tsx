import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { PlayStudio } from "@/components/play/play-studio";
import { auth } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Play studio",
  description:
    "Turn one line into a tiny playable browser game with your own AI provider key.",
};

function initialPromptFrom(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== "string") return "";
  return raw.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 500);
}

export default async function PlayPage({
  searchParams,
}: {
  searchParams: Promise<{ prompt?: string | string[] }>;
}) {
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  const params = await searchParams;
  const initialPrompt = initialPromptFrom(params.prompt);

  if (!session) {
    const next = initialPrompt
      ? `/play?prompt=${encodeURIComponent(initialPrompt)}`
      : "/play";
    redirect(`/login?next=${encodeURIComponent(next)}`);
  }

  return <PlayStudio userName={session.user.name} initialPrompt={initialPrompt} />;
}
