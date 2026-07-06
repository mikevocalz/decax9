// ponytail: same 6-line bus pattern as wakeBus — routes typed-offline answers
// to the OrbOfflineFallback component that owns the on-device TTS hook.
let speaker: ((text: string) => void) | null = null;
export const offlineBus = {
  speak: (text: string) => speaker?.(text),
  onSpeak: (cb: ((text: string) => void) | null) => { speaker = cb; },
};
