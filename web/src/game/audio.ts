export type GameSound =
  | "catch"
  | "bad"
  | "jump"
  | "slide"
  | "collect"
  | "whack"
  | "bomb"
  | "flip"
  | "match"
  | "mismatch"
  | "peek"
  | "win"
  | "lose"
  | "click";

interface ToneSpec {
  freq: number;
  to?: number;
  duration: number;
  type: OscillatorType;
  gain?: number;
  delay?: number;
}

const SOUND_MAP: Record<GameSound, ToneSpec[]> = {
  catch: [{ freq: 660, to: 880, duration: 0.12, type: "triangle" }],
  bad: [{ freq: 190, to: 90, duration: 0.24, type: "sawtooth", gain: 0.07 }],
  jump: [{ freq: 320, to: 640, duration: 0.15, type: "triangle" }],
  slide: [{ freq: 250, to: 160, duration: 0.12, type: "sine" }],
  collect: [
    { freq: 880, duration: 0.09, type: "sine" },
    { freq: 1320, duration: 0.1, type: "sine", delay: 0.08 },
  ],
  whack: [{ freq: 560, to: 240, duration: 0.11, type: "triangle", gain: 0.06 }],
  bomb: [{ freq: 150, to: 60, duration: 0.3, type: "sawtooth", gain: 0.08 }],
  flip: [{ freq: 700, to: 980, duration: 0.07, type: "sine" }],
  match: [
    { freq: 740, duration: 0.09, type: "triangle" },
    { freq: 1100, duration: 0.12, type: "triangle", delay: 0.08 },
  ],
  mismatch: [{ freq: 260, to: 170, duration: 0.2, type: "triangle" }],
  peek: [{ freq: 900, duration: 0.06, type: "sine" }],
  win: [
    { freq: 523, duration: 0.13, type: "triangle" },
    { freq: 659, duration: 0.13, type: "triangle", delay: 0.12 },
    { freq: 784, duration: 0.13, type: "triangle", delay: 0.24 },
    { freq: 1046, duration: 0.28, type: "triangle", delay: 0.36 },
  ],
  lose: [{ freq: 340, to: 120, duration: 0.45, type: "sawtooth", gain: 0.06 }],
  click: [{ freq: 520, duration: 0.05, type: "square", gain: 0.03 }],
};

type AudioContextCtor = new () => AudioContext;

function resolveAudioContext(): AudioContextCtor | null {
  if (typeof window === "undefined") return null;
  const candidate =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: AudioContextCtor })
      .webkitAudioContext;
  return candidate ?? null;
}

/**
 * Tiny WebAudio synth: no audio assets, every effect is a short oscillator
 * envelope. If the browser has no AudioContext (or throws), all calls become
 * harmless no-ops so the game still plays silently.
 */
export class GameAudio {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private muted = false;

  /** Must be called from a user gesture before sounds can play. */
  unlock(): void {
    if (this.context) {
      if (this.context.state === "suspended") {
        void this.context.resume().catch(() => undefined);
      }
      return;
    }
    const Ctor = resolveAudioContext();
    if (!Ctor) return;
    try {
      const context = new Ctor();
      const master = context.createGain();
      master.gain.value = 1;
      master.connect(context.destination);
      this.context = context;
      this.master = master;
      if (context.state === "suspended") {
        void context.resume().catch(() => undefined);
      }
    } catch {
      this.context = null;
      this.master = null;
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  play(sound: GameSound): void {
    if (this.muted) return;
    this.unlock();
    const context = this.context;
    const master = this.master;
    if (!context || !master) return;
    try {
      for (const tone of SOUND_MAP[sound]) {
        const start = context.currentTime + (tone.delay ?? 0);
        const end = start + tone.duration;
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = tone.type;
        oscillator.frequency.setValueAtTime(tone.freq, start);
        if (tone.to !== undefined) {
          oscillator.frequency.exponentialRampToValueAtTime(tone.to, end);
        }
        const peak = tone.gain ?? 0.055;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(peak, start + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, end);
        oscillator.connect(gain);
        gain.connect(master);
        oscillator.start(start);
        oscillator.stop(end + 0.02);
      }
    } catch {
      // Audio is an enhancement only; never let it break gameplay.
    }
  }

  dispose(): void {
    if (this.context) {
      void this.context.close().catch(() => undefined);
    }
    this.context = null;
    this.master = null;
  }
}

export function createGameAudio(): GameAudio {
  return new GameAudio();
}
