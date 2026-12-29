import type { CatcherGameSpec, RunnerGameSpec } from "./spec";

/** Sample Catcher spec used by tests and the internal engine bench. */
export const DEMO_CATCHER_SPEC: CatcherGameSpec = {
  template: "catcher",
  title: "Samosas in the Sky",
  tagline: "Catch the hot samosas. Let the chilli bombs fall past.",
  instructions: "Move the basket under falling snacks. Catch good ones, dodge bad ones.",
  win_message: "Snack rush complete!",
  lose_message: "The basket could not take the heat.",
  palette: {
    background: "#12121B",
    primary: "#D4FF3F",
    accent: "#FF5A36",
    danger: "#FF4D6D",
    text: "#F5F0E6",
  },
  player: {
    shape: "circle",
    color: "#D4FF3F",
    accent_color: "#FF5A36",
    accessory: "hat",
    expression: "happy",
    label: "Chef",
  },
  fall_speed: 5,
  spawn_interval_ms: 800,
  duration_seconds: 30,
  lives: 3,
  good_items: [
    {
      name: "Samosa",
      sprite: {
        shape: "triangle",
        color: "#F2B544",
        accent_color: "#7A3E00",
        accessory: "none",
        expression: "happy",
      },
      points: 10,
      effect: "points",
    },
    {
      name: "Chutney",
      sprite: {
        shape: "blob",
        color: "#5BD08A",
        accent_color: "#0E5A33",
        accessory: "none",
        expression: "grin",
      },
      points: 15,
      effect: "bonus",
    },
    {
      name: "Golden Samosa",
      sprite: {
        shape: "star",
        color: "#FFD84D",
        accent_color: "#FF5A36",
        accessory: "crown",
        expression: "happy",
      },
      points: 20,
      effect: "life",
    },
    {
      name: "Mint Chutney",
      sprite: {
        shape: "diamond",
        color: "#8DD6FF",
        accent_color: "#1E4E6B",
        accessory: "none",
        expression: "surprised",
      },
      points: 5,
      effect: "slow",
    },
  ],
  bad_items: [
    {
      name: "Chilli Bomb",
      sprite: {
        shape: "circle",
        color: "#FF4D6D",
        accent_color: "#F5F0E6",
        accessory: "none",
        expression: "grin",
      },
      damage: 1,
    },
    {
      name: "Burnt Pakora",
      sprite: {
        shape: "blob",
        color: "#6B4A36",
        accent_color: "#2B1A12",
        accessory: "none",
        expression: "sleepy",
      },
      damage: 1,
    },
  ],
};

/** Sample Runner spec used by tests and the internal engine bench. */
export const DEMO_RUNNER_SPEC: RunnerGameSpec = {
  template: "runner",
  title: "Rooftop Rickshaw Run",
  tagline: "Jump crates and pigeons. Grab chai on the way.",
  instructions: "Jump over ground obstacles and slide under flying ones.",
  win_message: "Rooftop route cleared!",
  lose_message: "The rickshaw needs a pit stop.",
  palette: {
    background: "#0E1620",
    primary: "#5CE1E6",
    accent: "#FF5A36",
    danger: "#FF4D6D",
    text: "#F5F0E6",
  },
  player: {
    shape: "blob",
    color: "#D4FF3F",
    accent_color: "#FF5A36",
    accessory: "scarf",
    expression: "determined",
    label: "Rani",
  },
  base_speed: 4,
  obstacle_interval_ms: 900,
  duration_seconds: 30,
  lives: 3,
  obstacles: [
    {
      name: "Cone",
      sprite: {
        shape: "triangle",
        color: "#FF5A36",
        accent_color: "#F5F0E6",
        accessory: "none",
        expression: "surprised",
      },
      kind: "ground",
    },
    {
      name: "Pigeon",
      sprite: {
        shape: "diamond",
        color: "#8DD6FF",
        accent_color: "#F5F0E6",
        accessory: "antenna",
        expression: "happy",
      },
      kind: "flying",
    },
    {
      name: "Crate",
      sprite: {
        shape: "square",
        color: "#C98B4A",
        accent_color: "#5B3517",
        accessory: "none",
        expression: "determined",
      },
      kind: "ground",
    },
  ],
  collectibles: [
    {
      name: "Chai",
      sprite: {
        shape: "circle",
        color: "#FFB347",
        accent_color: "#6B3A00",
        accessory: "none",
        expression: "happy",
      },
      points: 15,
    },
    {
      name: "Star Token",
      sprite: {
        shape: "star",
        color: "#FFD84D",
        accent_color: "#FF5A36",
        accessory: "none",
        expression: "grin",
      },
      points: 25,
    },
  ],
};
