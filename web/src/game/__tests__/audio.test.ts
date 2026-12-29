import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { GameAudio, createGameAudio } from "../audio";

class FakeAudioParam {
  value = 0;
  events: Array<{ type: string; value: number; time: number }> = [];

  setValueAtTime(value: number, time: number): this {
    this.events.push({ type: "set", value, time });
    this.value = value;
    return this;
  }

  exponentialRampToValueAtTime(value: number, time: number): this {
    this.events.push({ type: "ramp", value, time });
    this.value = value;
    return this;
  }
}

class FakeGainNode {
  gain = new FakeAudioParam();
  connections: unknown[] = [];

  connect(destination: unknown): unknown {
    this.connections.push(destination);
    return destination;
  }
}

class FakeOscillatorNode {
  type = "sine";
  frequency = new FakeAudioParam();
  connections: unknown[] = [];
  startCalls: number[] = [];
  stopCalls: number[] = [];

  connect(destination: unknown): unknown {
    this.connections.push(destination);
    return destination;
  }

  start(when: number): void {
    this.startCalls.push(when);
  }

  stop(when: number): void {
    this.stopCalls.push(when);
  }
}

class FakeAudioContext {
  static instances: FakeAudioContext[] = [];

  state: AudioContextState = "suspended";
  currentTime = 2;
  destination = { name: "destination" };
  resumeCalls = 0;
  closeCalls = 0;
  oscillators: FakeOscillatorNode[] = [];
  gains: FakeGainNode[] = [];

  constructor() {
    FakeAudioContext.instances.push(this);
  }

  resume = (): Promise<void> => {
    this.resumeCalls += 1;
    this.state = "running";
    return Promise.resolve();
  };

  close = (): Promise<void> => {
    this.closeCalls += 1;
    this.state = "closed";
    return Promise.resolve();
  };

  createGain = (): FakeGainNode => {
    const gain = new FakeGainNode();
    this.gains.push(gain);
    return gain;
  };

  createOscillator = (): FakeOscillatorNode => {
    const oscillator = new FakeOscillatorNode();
    this.oscillators.push(oscillator);
    return oscillator;
  };
}

const windowWithAudio = window as unknown as {
  AudioContext?: unknown;
  webkitAudioContext?: unknown;
};

const originalAudioContext = windowWithAudio.AudioContext;
const originalWebkitAudioContext = windowWithAudio.webkitAudioContext;

function installFakeAudioContext(): void {
  FakeAudioContext.instances = [];
  windowWithAudio.AudioContext = FakeAudioContext;
  windowWithAudio.webkitAudioContext = undefined;
}

function restoreAudioContext(): void {
  windowWithAudio.AudioContext = originalAudioContext;
  windowWithAudio.webkitAudioContext = originalWebkitAudioContext;
}

describe("GameAudio", () => {
  beforeEach(() => {
    installFakeAudioContext();
  });

  afterEach(() => {
    restoreAudioContext();
  });

  test("createGameAudio returns a quiet GameAudio instance", () => {
    const audio = createGameAudio();
    expect(audio).toBeInstanceOf(GameAudio);
    expect(audio.isMuted()).toBe(false);
  });

  test("unlock creates one context and resumes it once", () => {
    const audio = new GameAudio();
    audio.unlock();
    audio.unlock();
    expect(FakeAudioContext.instances).toHaveLength(1);
    const context = FakeAudioContext.instances[0]!;
    expect(context.resumeCalls).toBe(1);
    expect(context.gains).toHaveLength(1);
    expect(context.gains[0]?.gain.value).toBe(1);
    expect(context.gains[0]?.connections).toEqual([context.destination]);
  });

  test("play without unlock lazily creates the context and schedules one tone", () => {
    const audio = new GameAudio();
    audio.play("catch");
    expect(FakeAudioContext.instances).toHaveLength(1);
    const context = FakeAudioContext.instances[0]!;
    expect(context.oscillators).toHaveLength(1);
    const oscillator = context.oscillators[0]!;
    expect(oscillator.type).toBe("triangle");
    expect(oscillator.frequency.events[0]).toEqual({
      type: "set",
      value: 660,
      time: 2,
    });
    expect(oscillator.frequency.events[1]?.type).toBe("ramp");
    expect(oscillator.frequency.events[1]?.value).toBe(880);
    expect(oscillator.startCalls).toEqual([2]);
    expect(oscillator.stopCalls[0]).toBeGreaterThan(2.12);
    expect(oscillator.connections).toHaveLength(1);
    const master = context.gains[0]!;
    const toneGain = context.gains[1]!;
    expect(oscillator.connections[0]).toBe(toneGain);
    expect(toneGain.connections).toEqual([master]);

    const envelope = toneGain.gain.events;
    expect(envelope.map((event) => event.type)).toEqual(["set", "ramp", "ramp"]);
    expect(envelope[0]?.value).toBe(0.0001);
    expect(envelope[1]?.value).toBeCloseTo(0.055, 5);
    expect(envelope[2]?.value).toBe(0.0001);
  });

  test("each sound type plays the expected number of tones", () => {
    const audio = new GameAudio();
    audio.play("collect");
    expect(FakeAudioContext.instances[0]?.oscillators).toHaveLength(2);
    const context = FakeAudioContext.instances[0]!;
    expect(context.oscillators[0]?.frequency.events[0]?.value).toBe(880);
    expect(context.oscillators[1]?.frequency.events[0]?.value).toBe(1320);
    expect(context.oscillators[1]?.startCalls[0]).toBeCloseTo(2.08, 5);

    audio.play("win");
    expect(context.oscillators).toHaveLength(6);
    const last = context.oscillators[5]!;
    expect(last.startCalls[0]).toBeCloseTo(2.36, 5);
    expect(last.stopCalls[0]).toBeGreaterThan(2.64);

    audio.play("bad");
    const badOsc = context.oscillators[6]!;
    expect(badOsc.type).toBe("sawtooth");
    expect(badOsc.frequency.events[1]?.type).toBe("ramp");
    expect(badOsc.frequency.events[1]?.value).toBe(90);
  });

  test("Whack and Match sounds synthesize the expected tones", () => {
    const audio = new GameAudio();
    audio.play("whack");
    audio.play("bomb");
    audio.play("flip");
    audio.play("match");
    audio.play("mismatch");
    audio.play("peek");
    const context = FakeAudioContext.instances[0]!;
    // 1 + 1 + 1 + 2 + 1 + 1 tones
    expect(context.oscillators).toHaveLength(7);
    expect(context.oscillators[0]?.type).toBe("triangle");
    expect(context.oscillators[1]?.type).toBe("sawtooth");
    expect(context.oscillators[2]?.frequency.events[0]?.value).toBe(700);
    expect(context.oscillators[3]?.frequency.events[0]?.value).toBe(740);
    expect(context.oscillators[4]?.frequency.events[0]?.value).toBe(1100);
    expect(context.oscillators[5]?.frequency.events[0]?.value).toBe(260);
    expect(context.oscillators[6]?.type).toBe("sine");
  });

  test("muting suppresses sounds until unmuted", () => {
    const audio = new GameAudio();
    audio.unlock();
    const context = FakeAudioContext.instances[0]!;
    audio.play("jump");
    expect(context.oscillators).toHaveLength(1);

    audio.setMuted(true);
    expect(audio.isMuted()).toBe(true);
    audio.play("jump");
    audio.play("win");
    expect(context.oscillators).toHaveLength(1);

    audio.setMuted(false);
    audio.play("jump");
    expect(context.oscillators).toHaveLength(2);
  });

  test("dispose closes the context and the next play opens a fresh one", () => {
    const audio = new GameAudio();
    audio.play("click");
    const first = FakeAudioContext.instances[0]!;
    audio.dispose();
    expect(first.closeCalls).toBe(1);

    audio.play("click");
    expect(FakeAudioContext.instances).toHaveLength(2);
    const second = FakeAudioContext.instances[1]!;
    expect(second.state).toBe("running");
    expect(second.oscillators).toHaveLength(1);
  });

  test("missing or broken AudioContext turns sound into a safe no-op", () => {
    windowWithAudio.AudioContext = undefined;
    windowWithAudio.webkitAudioContext = undefined;
    const audio = new GameAudio();
    expect(() => {
      audio.unlock();
      audio.play("win");
      audio.play("lose");
    }).not.toThrow();

    class ThrowingAudioContext {
      constructor() {
        throw new Error("audio blocked");
      }
    }
    windowWithAudio.AudioContext = ThrowingAudioContext;
    const broken = new GameAudio();
    expect(() => broken.play("catch")).not.toThrow();
    expect(FakeAudioContext.instances).toHaveLength(0);
  });

  test("falls back to webkitAudioContext and survives node failures", () => {
    windowWithAudio.AudioContext = undefined;
    windowWithAudio.webkitAudioContext = FakeAudioContext;
    const audio = new GameAudio();
    audio.play("slide");
    expect(FakeAudioContext.instances).toHaveLength(1);
    expect(FakeAudioContext.instances[0]?.oscillators).toHaveLength(1);

    const context = FakeAudioContext.instances[0]!;
    const originalCreate = context.createOscillator;
    context.createOscillator = () => {
      throw new Error("node failed");
    };
    expect(() => audio.play("catch")).not.toThrow();
    context.createOscillator = originalCreate;
  });
});
