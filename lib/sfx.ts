import { AudioContext } from 'react-native-audio-api';

/**
 * Tiny non-spatial UI sound player (react-native-audio-api). Decodes each
 * asset once, caches the buffer, and plays through a shared context. For
 * short menu blips — no positioning, minimal overhead.
 */
let ctx: AudioContext | null = null;
const buffers = new Map<number, unknown>();

function context(): AudioContext {
  if (!ctx) ctx = new AudioContext();
  return ctx;
}

export async function preloadSfx(modules: number[]): Promise<void> {
  const c = context();
  await Promise.all(
    modules.map(async (m) => {
      if (buffers.has(m)) return;
      try { buffers.set(m, await c.decodeAudioData(m as unknown as number)); }
      catch { /* asset missing — silent */ }
    })
  );
}

export function playSfx(assetModule: number, volume = 1): void {
  const c = context();
  const play = (buf: unknown) => {
    try {
      const gain = c.createGain();
      gain.gain.value = volume;
      gain.connect(c.destination);
      const node = c.createBufferSource();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      node.buffer = buf as any;
      node.connect(gain);
      node.start(c.currentTime);
    } catch { /* ignore */ }
  };
  const cached = buffers.get(assetModule);
  if (cached) { play(cached); return; }
  void c.decodeAudioData(assetModule as unknown as number)
    .then((buf) => { buffers.set(assetModule, buf); play(buf); })
    .catch(() => { /* silent */ });
}
