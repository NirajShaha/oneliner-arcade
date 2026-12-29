# ADR-0003: Client-side Canvas share card (1200×630 PNG)

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

Players need a simple way to show off a generated game outside the arcade. The app already renders every game from a strict `GameSpec` with procedural Canvas 2D sprites, and the project promises $0 local cost with no generated code or external assets. A share card should look like the game (palette, sprites, title, tagline) and download as a normal PNG without a server image service, headless browser, or extra dependency.

## Decisions

1. **Draw the card in the browser with Canvas 2D.** `web/src/game/share-card.ts` renders a fixed 1200×630 card with `renderShareCard(ctx, spec, { score, status })`. It uses only the validated `GameSpec` (palette, title, tagline, template, player and one/two featured sprite recipes), existing `drawSprite`/color helpers and plain canvas primitives. No external images, fonts, URLs or AI-supplied code are loaded; the function never mutates the spec.
2. **Layout.** Brand row (`1L` mark, `ONE LINE ARCADE`, template badge `TEMPLATE · 480×360 CANVAS`), editorial left column (overline, wrapped title, wrapped tagline, outcome/CTA pill), right hero art (rings, orbit dots, player sprite and up to two supporting sprites), and footer (`TYPE IT. PLAY IT. SHARE IT.` + `FIXED CANVAS 2D · NO GENERATED CODE`). The pill shows `ROUND CLEARED · n PTS` on win, `ROUND OVER · n PTS` on loss, `SCORE n PTS` while playing/paused, and `PLAYABLE IN YOUR BROWSER` when ready.
3. **Download without a backend.** `downloadShareCard()` creates the canvas, asks `canvas.toBlob(..., "image/png")`, turns the blob into an object URL, appends a temporary `<a download>` link, clicks it, removes the link and revokes the URL after a second. If `toBlob` is missing or throws, it falls back to `canvas.toDataURL("image/png")`. The filename is the slugified title (≤48 chars, fallback `game`) plus `-oneliner-arcade-card.png`.
4. **Entry points.** `GamePlayer` exposes a `Download share card` header icon on every state and a `Share card` button on the win/lose overlay. Errors surface through a toast; successful downloads report the filename. The generator is reusable by later share pages; server-side OG images (Session 15) remain a separate concern.

## Consequences

- **Positive:** zero server cost and no upload/storage; works offline after load; uses only the spec data already trusted by the engine; deterministic and testable with the recording fake 2D context and stubbed `toBlob`/`URL`/anchor click; one implementation can serve the player, share page and future studio.
- **Trade-offs:** card typography uses system UI/mono fonts rather than bundling the site's display webfonts, so letterforms vary slightly across operating systems; the PNG is regenerated on each click (fine for a 1200×630 flat-colour card); very long titles/taglines are clamped to two wrapped lines with an ellipsis.
- **Deferred:** server-rendered Open Graph images for `/g/[slug]` and automatic image uploads for social posts are not part of this session.
