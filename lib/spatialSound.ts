import { AudioContext } from 'react-native-audio-api';

/**
 * One-shot spatial sound through react-native-audio-api — a decoded buffer
 * routed StereoPanner → Gain → destination, positioned in world space and
 * repanned live from the head pose (same inverse-distance + pan math the orb
 * voice uses in orbAgent). Auto-closes on end.
 *
 * Metro serves the require()'d asset bytes separately, so passing the module
 * id straight to decodeAudioData never inlines the file into the JS bundle.
 */
type Vec3 = [number, number, number];

export interface SpatialHandle {
  /** Feed the current head pose while the sound plays. */
  updateListener: (pos: Vec3, forward: Vec3, up: Vec3) => void;
  /** Move the source (e.g. the orb was re-pinned). */
  setSource: (pos: Vec3) => void;
  /** Duck the volume (0..1 multiplier) — e.g. while the user speaks/asks. */
  duck: (mul: number) => void;
  stop: () => void;
}

export function playSpatial(
  assetModule: number,
  sourcePos: Vec3,
  opts: {
    volume?: number;
    onEnd?: () => void;
    log?: (m: string) => void;
    /** Begin fading out at this many seconds into playback. */
    fadeStartSec?: number;
    /** Fully silent + stopped by this many seconds (hard cutoff). */
    fadeEndSec?: number;
  } = {}
): SpatialHandle {
  const { volume = 1, onEnd, log = () => {}, fadeStartSec, fadeEndSec } = opts;
  const ctx = new AudioContext();

  const pan = ctx.createStereoPanner();
  const gain = ctx.createGain();
  gain.gain.value = volume;
  pan.connect(gain);
  gain.connect(ctx.destination);

  const src: Vec3 = [...sourcePos];
  let baseVol = volume;
  let closed = false;
  let startClock: number | null = null;
  let fadeTimer: ReturnType<typeof setTimeout> | null = null;
  // Environmental gain (base × distance × fade) and a separate duck multiplier
  // so ducking works even if the head pose stops updating.
  let envGain = volume;
  let duckMul = 1;

  const close = () => {
    if (closed) return;
    closed = true;
    if (fadeTimer) clearTimeout(fadeTimer);
    onEnd?.();
    void ctx.close();
  };

  // Time-based fade multiplier (1 → 0 across [fadeStartSec, fadeEndSec]).
  const fadeMul = (): number => {
    if (fadeStartSec == null || fadeEndSec == null || startClock == null) return 1;
    const t = ctx.currentTime - startClock;
    if (t <= fadeStartSec) return 1;
    if (t >= fadeEndSec) return 0;
    return 1 - (t - fadeStartSec) / (fadeEndSec - fadeStartSec);
  };

  (async () => {
    try {
      const buffer = await ctx.decodeAudioData(assetModule as unknown as number);
      if (closed) return;
      const node = ctx.createBufferSource();
      node.buffer = buffer;
      node.connect(pan);
      node.onEnded = close;
      startClock = ctx.currentTime + 0.02;
      node.start(startClock);
      // Hard cutoff at fadeEndSec even if the head pose stops updating.
      if (fadeEndSec != null) fadeTimer = setTimeout(close, fadeEndSec * 1000);
    } catch (e) {
      log(`[spatialSound] decode/play failed: ${String(e)}`);
      close();
    }
  })();

  return {
    updateListener: (pos, forward, up) => {
      if (closed) return;
      const dx = src[0] - pos[0];
      const dy = src[1] - pos[1];
      const dz = src[2] - pos[2];
      const dist = Math.max(Math.hypot(dx, dy, dz), 0.001);
      // right = forward × up
      const rx = forward[1] * up[2] - forward[2] * up[1];
      const ry = forward[2] * up[0] - forward[0] * up[2];
      const rz = forward[0] * up[1] - forward[1] * up[0];
      pan.pan.value = Math.max(-1, Math.min(1, (dx * rx + dy * ry + dz * rz) / dist));
      envGain = baseVol * Math.min(1, 2 / Math.max(dist, 2)) * fadeMul();
      gain.gain.value = envGain * duckMul;
    },
    setSource: (pos) => { src[0] = pos[0]; src[1] = pos[1]; src[2] = pos[2]; },
    duck: (mul) => {
      duckMul = Math.max(0, Math.min(1, mul));
      if (!closed) gain.gain.value = envGain * duckMul;
    },
    stop: () => {
      baseVol = 0;
      close();
    },
  };
}
