import { ImageResponse } from "next/og";

import { fetchPublicGameServer } from "@/lib/arcade-server";
import type { GamePalette, GameTemplate } from "@/game/spec";

export const alt = "A playable browser game on OneLine Arcade";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const FALLBACK_PALETTE: GamePalette = {
  background: "#12121B",
  primary: "#D4FF3F",
  accent: "#FF5A36",
  danger: "#FF4D6D",
  text: "#F5F0E6",
};

const TEMPLATE_LABELS: Record<GameTemplate, string> = {
  catcher: "Catcher",
  runner: "Runner",
  whack: "Whack",
  match: "Match",
};

export default async function OpenGraphImage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const result = await fetchPublicGameServer(slug);
  const game = result.status === "ok" ? result.game : null;
  const palette = game?.spec.palette ?? FALLBACK_PALETTE;
  const title = game?.title ?? "OneLine Arcade";
  const tagline =
    game?.tagline ?? "One line becomes a tiny playable browser game.";
  const template = game ? TEMPLATE_LABELS[game.template] : "Arcade";
  const creator = game?.creator_name ?? "OneLine Arcade";
  const plays = game?.plays ?? 0;
  const likes = game?.likes ?? 0;
  const titleSize = title.length > 26 ? 60 : title.length > 18 ? 70 : 82;
  const initial = title.trim().slice(0, 1).toUpperCase() || "1";

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          backgroundColor: palette.background,
          color: palette.text,
          padding: 54,
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            borderRadius: 30,
            border: `4px solid ${palette.primary}`,
            padding: 46,
            position: "relative",
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              flex: 1,
              paddingRight: 36,
            }}
          >
            <div style={{ display: "flex", alignItems: "center" }}>
              <div
                style={{
                  width: 54,
                  height: 54,
                  borderRadius: 14,
                  backgroundColor: palette.primary,
                  color: palette.background,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 25,
                  fontWeight: 800,
                  marginRight: 16,
                }}
              >
                1L
              </div>
              <div
                style={{
                  display: "flex",
                  fontSize: 24,
                  fontWeight: 700,
                  letterSpacing: 4,
                  color: palette.primary,
                }}
              >
                ONE LINE ARCADE
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column" }}>
              <div
                style={{
                  display: "flex",
                  fontSize: 19,
                  letterSpacing: 4,
                  color: palette.primary,
                  marginBottom: 16,
                }}
              >
                {`${template.toUpperCase()} · PLAYABLE PROMPT GAME`}
              </div>
              <div
                style={{
                  display: "flex",
                  fontSize: titleSize,
                  fontWeight: 800,
                  lineHeight: 1.04,
                  color: palette.text,
                  marginBottom: 18,
                }}
              >
                {title}
              </div>
              <div
                style={{
                  display: "flex",
                  fontSize: 28,
                  lineHeight: 1.35,
                  color: palette.text,
                  opacity: 0.78,
                }}
              >
                {tagline}
              </div>
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                fontSize: 18,
                color: palette.text,
              }}
            >
              <span style={{ color: palette.primary, fontWeight: 700, flexShrink: 0 }}>
                {creator}
              </span>
              <span
                style={{
                  opacity: 0.45,
                  marginLeft: 10,
                  marginRight: 10,
                  flexShrink: 0,
                }}
              >
                •
              </span>
              <span style={{ opacity: 0.75, flexShrink: 0 }}>{`${plays} plays`}</span>
              <span
                style={{
                  opacity: 0.45,
                  marginLeft: 10,
                  marginRight: 10,
                  flexShrink: 0,
                }}
              >
                •
              </span>
              <span style={{ opacity: 0.75, flexShrink: 0 }}>{`${likes} likes`}</span>
              <span
                style={{
                  opacity: 0.45,
                  marginLeft: 10,
                  marginRight: 10,
                  flexShrink: 0,
                }}
              >
                •
              </span>
              <span style={{ color: palette.primary, flexShrink: 0 }}>
                Play free in your browser
              </span>
            </div>
          </div>

          <div
            style={{
              width: 330,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <div
              style={{
                width: 280,
                height: 280,
                borderRadius: 140,
                backgroundColor: palette.accent,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: 14,
              }}
            >
              <div
                style={{
                  width: 252,
                  height: 252,
                  borderRadius: 126,
                  backgroundColor: palette.background,
                  border: `5px solid ${palette.primary}`,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    fontSize: 104,
                    fontWeight: 800,
                    color: palette.primary,
                    lineHeight: 1,
                  }}
                >
                  {initial}
                </div>
                <div
                  style={{
                    display: "flex",
                    fontSize: 17,
                    letterSpacing: 3,
                    color: palette.text,
                    opacity: 0.75,
                    marginTop: 8,
                  }}
                >
                  {template.toUpperCase()}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    ),
    { ...size },
  );
}
