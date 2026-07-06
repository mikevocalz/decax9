import { TextToSpeechModule, KOKORO_AMERICAN_ENGLISH_FEMALE_HEART } from 'react-native-executorch';

/**
 * D.E.C.A.'s ONE voice — Kokoro AF Heart, on-device, shared by every lane:
 * the Realtime agent (text mode → local synthesis), the offline fallback,
 * and the greeting. This is what makes her sound identical online/offline.
 *
 * Singleton because the model is ~hundreds of MB in memory and the module
 * allows one streaming session at a time.
 */
// Spoken pronunciation only — the transcript still displays "DECA". Kokoro
// reads "Decka" as DEK-uh (rhymes with Mecca); bare "DECA"/"D.E.C.A."/"Deca"
// phonemize unpredictably. Case-insensitive; covers dotted + plain forms.
function pronounce(text: string): string {
  return text
    .replace(/\bD\.\s?E\.\s?C\.\s?A\.?\b/gi, 'Decka') // D.E.C.A.
    .replace(/\bDECA\b/g, 'Decka')                    // DECA (all caps)
    .replace(/\bDeca\b/g, 'Decka');                   // Deca
}

let mod: TextToSpeechModule | null = null;
let loading: Promise<TextToSpeechModule> | null = null;

export interface VoiceStream {
  push: (text: string) => void;
  /** Finish: synthesize whatever remains, then end the chunk generator. */
  end: () => void;
  /** Barge-in: stop as fast as possible, drop the rest. */
  cancel: () => void;
}

export const decaVoice = {
  isReady: (): boolean => mod != null,

  load: (log: (m: string) => void = () => {}): Promise<TextToSpeechModule> => {
    if (!loading) {
      let lastPct = -1;
      loading = TextToSpeechModule.fromModelName(KOKORO_AMERICAN_ENGLISH_FEMALE_HEART, (p) => {
        const pct = Math.floor(p * 10) * 10;
        if (pct !== lastPct) { lastPct = pct; log(`[DECA-voice] kokoro download ${pct}%`); }
      }).then((m) => {
        mod = m;
        log('[DECA-voice] kokoro ready (on-device)');
        return m;
      });
    }
    return loading;
  },

  /** One-shot synthesis (offline answers, short lines). */
  forward: async (text: string): Promise<Float32Array> => {
    const m = mod ?? (await decaVoice.load());
    return m.forward(pronounce(text));
  },

  /**
   * Streaming synthesis for the Realtime text lane: push text deltas as they
   * arrive; chunks flow to onChunk as they're synthesized (24 kHz mono).
   * Falls back to one-shot forward-at-end while the model is still loading.
   */
  startStream: (
    onChunk: (wave: Float32Array) => void,
    onEnd: () => void,
    log: (m: string) => void = () => {}
  ): VoiceStream => {
    const m = mod;
    if (!m) {
      // Model not ready yet — buffer the whole utterance, speak it in one go.
      let buf = '';
      let cancelled = false;
      return {
        push: (t) => { buf += t; },
        end: () => {
          void decaVoice.forward(pronounce(buf)).then((w) => {
            if (!cancelled) { onChunk(w); onEnd(); }
          }).catch((e) => { log(`[DECA-voice] fallback synth failed: ${String(e)}`); onEnd(); });
        },
        cancel: () => { cancelled = true; },
      };
    }

    let cancelled = false;
    (async () => {
      try {
        for await (const chunk of m.stream({ stopAutomatically: false })) {
          if (cancelled) break;
          onChunk(chunk);
        }
      } catch (e) {
        log(`[DECA-voice] stream error: ${String(e)}`);
      } finally {
        onEnd();
      }
    })();

    // Word-boundary buffer: Realtime streams "DECA" as split tokens (D-E-C-A),
    // so pronounce() run per-delta never sees the whole word. Hold the trailing
    // partial word until a boundary arrives, apply pronounce() to COMPLETE
    // words, then feed Kokoro. Critical for the DEK-uh pronunciation.
    let pending = '';
    const flush = (final: boolean) => {
      if (final) {
        if (pending) { try { m.streamInsert(pronounce(pending)); } catch (e) { log(`[DECA-voice] insert: ${String(e)}`); } }
        pending = '';
        return;
      }
      const lastBoundary = Math.max(pending.lastIndexOf(' '), pending.lastIndexOf('\n'));
      if (lastBoundary >= 0) {
        const ready = pending.slice(0, lastBoundary + 1);
        pending = pending.slice(lastBoundary + 1);
        try { m.streamInsert(pronounce(ready)); } catch (e) { log(`[DECA-voice] insert: ${String(e)}`); }
      }
    };

    return {
      push: (t) => { pending += t; flush(false); },
      end: () => { flush(true); try { m.streamStop(false); } catch { /* not streaming */ } },
      cancel: () => {
        cancelled = true;
        pending = '';
        try { m.streamStop(true); } catch { /* not streaming */ }
      },
    };
  },
};
