export type GameTemplate = "catcher" | "runner" | "whack" | "match";

export type SpriteShape = "circle" | "square" | "triangle" | "diamond" | "star" | "blob";
export type SpriteAccessory =
  | "none"
  | "hat"
  | "crown"
  | "sunglasses"
  | "antenna"
  | "scarf"
  | "fin";
export type SpriteExpression = "happy" | "determined" | "sleepy" | "surprised" | "grin";

export interface GamePalette {
  background: string;
  primary: string;
  accent: string;
  danger: string;
  text: string;
}

export interface SpriteSpec {
  shape: SpriteShape;
  color: string;
  accent_color: string;
  accessory: SpriteAccessory;
  expression: SpriteExpression;
  label?: string | null;
}

export interface GameSpecBase {
  title: string;
  tagline: string;
  instructions: string;
  win_message: string;
  lose_message: string;
  palette: GamePalette;
  player: SpriteSpec;
}

export interface CatchGood {
  name: string;
  sprite: SpriteSpec;
  points: number;
  effect: "points" | "life" | "slow" | "bonus";
}

export interface CatchBad {
  name: string;
  sprite: SpriteSpec;
  damage: number;
}

export interface CatcherGameSpec extends GameSpecBase {
  template: "catcher";
  fall_speed: number;
  spawn_interval_ms: number;
  duration_seconds: number;
  lives: number;
  good_items: CatchGood[];
  bad_items: CatchBad[];
}

export interface RunnerObstacle {
  name: string;
  sprite: SpriteSpec;
  kind: "ground" | "flying";
}

export interface RunnerCollectible {
  name: string;
  sprite: SpriteSpec;
  points: number;
}

export interface RunnerGameSpec extends GameSpecBase {
  template: "runner";
  base_speed: number;
  obstacle_interval_ms: number;
  duration_seconds: number;
  lives: number;
  obstacles: RunnerObstacle[];
  collectibles: RunnerCollectible[];
}

export interface WhackTarget {
  name: string;
  sprite: SpriteSpec;
  points: number;
}

export interface WhackBomb {
  name: string;
  sprite: SpriteSpec;
}

export interface WhackGameSpec extends GameSpecBase {
  template: "whack";
  round_duration_seconds: number;
  spawn_interval_ms: number;
  target_lifetime_ms: number;
  lives: number;
  targets: WhackTarget[];
  bombs: WhackBomb[];
}

export interface MatchCard {
  name: string;
  sprite: SpriteSpec;
}

export interface MatchGameSpec extends GameSpecBase {
  template: "match";
  card_pairs: number;
  card_items: MatchCard[];
  peek_ms: number;
  time_limit_seconds: number;
}

export type GameSpec =
  | CatcherGameSpec
  | RunnerGameSpec
  | WhackGameSpec
  | MatchGameSpec;
