# ADR-0002: Fixed Canvas 2D engine with pure simulation and render layers

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

`GameSpec` is already the only AI output the app trusts: a strict JSON object with template, palette, sprite recipe and bounded gameplay numbers. Session 12 needs the browser side of that contract — a fixed engine that turns a validated spec into a playable game, with keyboard/touch controls, HUD, sound, pause and game over. The engine must be testable without a real browser, stay small, and leave room for the remaining Whack and Match templates.

## Decisions

1. **Fixed 480×360 logical playfield.** All gameplay and drawing happen in a 480×360 coordinate space. The canvas backing store is scaled to its CSS width (times device pixel ratio, capped at 2×) and a transform maps logical units to device pixels. Collision, movement and sprite sizes never depend on CSS size, so gameplay is identical on phones and desktops.
2. **Pure simulation separate from rendering.** `src/game/simulation.ts` contains plain TypeScript state machines (`CatcherState`, `RunnerState`) and `stepGame` / `getHud`. It has no DOM or canvas references, accepts fixed-step deltas (clamped to 100 ms), uses an injectable random function (with a seeded mulberry32 PRNG for tests) and returns typed events (`catch`, `catch-bad`, `jump`, `slide`, `collect`, `hit`, `win`, `lose`, …). `src/game/render.ts` only reads state to draw; it never mutates it.
3. **Canvas 2D sprite recipes only.** `src/game/sprites.ts` draws each allowed shape (circle, square, triangle, diamond, star, blob), face expression, accessory and optional label with plain canvas primitives. No images, fonts, SVG paths or code from AI are loaded or executed; palette colors come from validated hex strings.
4. **Tiny WebAudio synth.** `src/game/audio.ts` maps game events to short oscillator/gain envelopes created lazily after a user gesture. Missing or blocked `AudioContext` turns every call into a no-op, so the game still plays silently; a mute button controls the master output.
5. **React shell owns lifecycle, not physics.** `components/game/game-player.tsx` wraps the engine in a client component: it runs the `requestAnimationFrame` loop (dt-capped), samples inputs each frame, syncs a DOM HUD (`score`, `time`, `lives`, progress, slow badge), maps keyboard, pointer drag and hold buttons into one `GameInput`, and shows ready/paused/win/lose overlays. Re-rendering to the DOM only happens when HUD values change; canvas frames do not trigger React renders. The inner player is keyed by the serialized spec so a new spec starts from a fresh ready state.
6. **Fairness tuning mirrors the Python simulator.** Catcher: basket speed 310 px/s (drag cap 460 px/s), catch zone at the basket rim, bad-item damage from the spec, `life`/`slow`/`bonus`/`points` effects, 3.2 s slow window at 0.55× fall speed, duration-based win. Runner: jump velocity 390 px/s with gravity 1150 px/s², 650 ms slide, 900 ms invulnerability blink, ground obstacles cleared by a 40 px jump offset, flying obstacles cleared by sliding, collectibles require a 15 px jump, speed = `150 + base_speed × 35` px/s. A pure-Python `simulate_playability` check still decides whether an AI spec is accepted before it reaches the browser.

## Consequences

- **Positive:** fast, deterministic unit tests for every rule; renderer tests with a recording fake 2D context; component tests with Happy DOM and a controlled `requestAnimationFrame`; no browser/runtime dependency in the simulation; no generated code execution; small bundle (zero engine runtime dependencies beyond React); sprite styles are consistent across all generated games.
- **Trade-offs:** the fixed template set limits what a prompt can create (the product promise is "one line, one of four arcade games"); canvas HUD is drawn in DOM over the canvas for accessibility/testability, so visual alignment needs a small amount of layout care; the engine runs on the main thread (fine for tiny 2D scenes, no WebGL in the MVP).
- **Deferred:** Whack and Match templates plus share-card export arrive in Session 13; the engine bench at `/engine` is an internal, noindex preview until the `/play` studio wires generated games into `GamePlayer` (Session 14).
