import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export function GET() {
  const commit =
    process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.GITHUB_SHA ?? process.env.GIT_SHA ?? "dev";
  return NextResponse.json(
    { status: "ok", commit },
    { headers: { "Cache-Control": "no-store" } },
  );
}
