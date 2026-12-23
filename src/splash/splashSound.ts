// The launch sound, synthesized and scored to the splash: one note divides into an eight-voice
// chord as the cells divide, then every voice slides home as they fuse, to a major chord a quarter
// tone above E-flat. Skipped with reduced motion (there is no animation to follow) or when turned
// off in Settings.
import { getAppConfig } from "../app/appConfig";
import { settingsFromConfig } from "../app/settings/settingsValues";
import { CELL_TIMING, STAGES, type Stage } from "./splashTimeline";

const VOLUME = 0.6;
const ROOM_LEVEL = 0.22;
const ROOM_SECONDS = 1.4;
const TAIL_MS = 4000; // the last notes and the room have died away by then

// When each daughter cell visibly pulls away (the fast part of its path in splashTimeline.ts).
const FIRST_SPLIT_MS = 760;
const LEFT_SPLIT_MS = 1330;
const RIGHT_SPLIT_MS = 1440;
const LAND_MS = CELL_TIMING.settle - 15;
const CHOIR_END_MS = 3400;

const VOICE_GAIN = 0.0275;
const LOWEST_VOICE_GAIN = 0.04;
const VOICE_DETUNE_CENTS = [-6, 6];

interface Chord {
  /** When the voices start sliding to it, and for how long. */
  ms: number;
  glideMs: number;
  /** One MIDI note per voice, low to high. Fractions fall between the piano's keys. */
  notes: readonly number[];
}

const UNISON = [45, 45, 57, 57, 57, 57, 57, 57];
const CHORDS: readonly Chord[] = [
  { ms: FIRST_SPLIT_MS - 20, glideMs: 170, notes: [38, 45, 53, 57, 60, 64, 64, 69] }, // Dm9
  { ms: LEFT_SPLIT_MS - 20, glideMs: 150, notes: [46, 50, 56, 60, 62, 64, 67, 73] }, // Bb9#11, pointing at E-flat
  // Home: E-flat major 9 raised a quarter tone, in pure (just) tuning.
  { ms: CELL_TIMING.fuseStart, glideMs: LAND_MS - CELL_TIMING.fuseStart, notes: [39.5, 46.52, 51.5, 55.36, 58.52, 62.38, 65.54, 70.52] },
];
const LANDING_NOTES = [51.5, 58.52, 67.36, 70.52, 74.38, 77.54];
const LANDING_ROLL_MS = 22;
const THUD_NOTE = 39.5;
const EYE_NOTES = [86.38, 82.52];
const EYE_GAP_MS = 90;

function hz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

interface Tone {
  /** Start, in context time. */
  t: number;
  f: number;
  /** Pitch it slides from, over `glide` seconds. */
  from?: number;
  glide?: number;
  attack: number;
  decay: number;
  gain: number;
}

function tone(ctx: AudioContext, out: AudioNode, { t, f, from = f, glide = 0.08, attack, decay, gain }: Tone): void {
  if (t < ctx.currentTime) return; // audio came up late: drop what was missed rather than bunch it up
  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(f, t + glide);
  env.gain.setValueAtTime(0, t);
  env.gain.linearRampToValueAtTime(gain, t + attack);
  env.gain.setTargetAtTime(0, t + attack, decay / 4);
  osc.connect(env).connect(out);
  osc.start(t);
  osc.stop(t + attack + decay * 2);
}

/** Eight sung voices gliding from chord to chord. `at` turns splash ms into context time. */
function choir(ctx: AudioContext, out: AudioNode, at: (ms: number) => number): void {
  const lowpass = ctx.createBiquadFilter();
  lowpass.type = "lowpass";
  lowpass.Q.value = 0.8;
  lowpass.frequency.setValueAtTime(500, at(0));
  lowpass.frequency.linearRampToValueAtTime(1100, at(CELL_TIMING.fuseStart));
  lowpass.frequency.exponentialRampToValueAtTime(2800, at(LAND_MS + 35)); // opens up on arrival
  lowpass.frequency.exponentialRampToValueAtTime(900, at(CHOIR_END_MS));

  const swell = ctx.createGain();
  swell.gain.setValueAtTime(0, at(0));
  swell.gain.linearRampToValueAtTime(0.7, at(400));
  swell.gain.linearRampToValueAtTime(0.9, at(CELL_TIMING.fuseStart));
  swell.gain.linearRampToValueAtTime(1.1, at(LAND_MS));
  swell.gain.setTargetAtTime(0.6, at(LAND_MS + 75), 0.4);
  swell.gain.setTargetAtTime(0, at(CHOIR_END_MS), 0.25);
  lowpass.connect(swell).connect(out);

  UNISON.forEach((firstNote, voice) => {
    const level = ctx.createGain();
    level.gain.value = voice === 0 ? LOWEST_VOICE_GAIN : VOICE_GAIN;
    level.connect(lowpass);
    for (const cents of VOICE_DETUNE_CENTS) {
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.detune.value = cents + (voice % 3) - 1;
      osc.frequency.setValueAtTime(hz(firstNote), at(0));
      CHORDS.forEach(({ ms, glideMs, notes }, i) => {
        const previous = i === 0 ? firstNote : CHORDS[i - 1].notes[voice];
        osc.frequency.setValueAtTime(hz(previous), at(ms));
        osc.frequency.exponentialRampToValueAtTime(hz(notes[voice]), at(ms + glideMs));
      });
      osc.connect(level);
      osc.start(at(0));
      osc.stop(at(CHOIR_END_MS) + 1.5);
    }
  });
}

function bloop(ctx: AudioContext, out: AudioNode, t: number, f: number, gain: number): void {
  tone(ctx, out, { t, from: f * 0.45, f, glide: 0.11, attack: 0.015, decay: 0.3, gain });
  tone(ctx, out, { t: t + 0.03, from: f, f: f * 2, glide: 0.07, attack: 0.01, decay: 0.12, gain: gain * 0.25 });
}

function mallet(ctx: AudioContext, out: AudioNode, t: number, f: number, gain: number, decay: number): void {
  tone(ctx, out, { t, f, attack: 0.004, decay, gain });
  tone(ctx, out, { t, f: f * 2, attack: 0.004, decay: decay * 0.5, gain: gain * 0.22 });
  tone(ctx, out, { t, f: f * 3.93, attack: 0.002, decay: 0.16, gain: gain * 0.2 });
}

/** The dry signal plus a short synthetic room. */
function createOutput(ctx: AudioContext): AudioNode {
  const input = ctx.createGain();
  const master = ctx.createGain();
  const room = ctx.createConvolver();
  const wet = ctx.createGain();
  const length = Math.floor(ctx.sampleRate * ROOM_SECONDS);
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
  for (const channel of [0, 1]) {
    impulse.copyToChannel(Float32Array.from({ length }, (_, i) => (Math.random() * 2 - 1) * (1 - i / length) ** 4), channel);
  }
  room.buffer = impulse;
  wet.gain.value = ROOM_LEVEL;
  master.gain.value = VOLUME;
  input.connect(master);
  input.connect(room).connect(wet).connect(master);
  master.connect(ctx.destination);
  return input;
}

function stageMs(stage: Stage): number {
  return STAGES.find(([name]) => name === stage)?.[1] ?? 0;
}

/** Schedules the whole score; `t0` is the splash's start in context time. */
function scheduleScore(ctx: AudioContext, out: AudioNode, t0: number): void {
  const at = (ms: number) => t0 + ms / 1000;
  const now = ctx.currentTime;
  if (now > at(LAND_MS)) return; // audio came up after the resolve: nothing left worth playing

  // A late choir joins mid-phrase. Clamped because Web Audio rejects negative times.
  choir(ctx, out, (ms) => Math.max(now, at(ms)));
  bloop(ctx, out, at(FIRST_SPLIT_MS), hz(64), 0.14);
  bloop(ctx, out, at(LEFT_SPLIT_MS), hz(67), 0.12);
  bloop(ctx, out, at(RIGHT_SPLIT_MS), hz(73), 0.12);

  const thud = hz(THUD_NOTE);
  tone(ctx, out, { t: at(LAND_MS - 15), from: thud * 2.3, f: thud, glide: 0.12, attack: 0.005, decay: 0.45, gain: 0.26 });
  LANDING_NOTES.forEach((note, i) => mallet(ctx, out, at(LAND_MS + i * LANDING_ROLL_MS), hz(note), 0.085 - i * 0.005, 2));
  EYE_NOTES.forEach((note, i) => mallet(ctx, out, at(stageMs("eyes") + i * EYE_GAP_MS), hz(note), 0.05, 0.9));
}

/** Plays the launch sound. Call in the same tick as `runSplash`, which it stays in step with. */
export async function playSplashSound(): Promise<void> {
  const startedAt = performance.now();
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  try {
    if (!settingsFromConfig(await getAppConfig()).isLaunchSoundOn) return;
    const ctx = new AudioContext();
    const out = createOutput(ctx);
    await ctx.resume();
    scheduleScore(ctx, out, ctx.currentTime - (performance.now() - startedAt) / 1000);
    setTimeout(() => {
      ctx.close().catch((error: unknown) => console.warn("[splash] couldn't close audio", error));
    }, CELL_TIMING.end + TAIL_MS);
  } catch (error: unknown) {
    console.warn("[splash] couldn't play the launch sound", error); // never worth holding up launch
  }
}
