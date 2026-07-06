import React, { useEffect, useRef } from 'react';
import { useSpeechToText, WHISPER_TINY_EN } from 'react-native-executorch';
import { AudioContext, AudioRecorder } from 'react-native-audio-api';
import { useUiStore, DECA_GREETING } from '../lib/uiStore';
import { answerFromArchive, type OrbArchive } from '../lib/orbKnowledge';
import { offlineBus } from '../lib/offlineBus';
import { decaVoice } from '../lib/decaVoice';

/**
 * D.E.C.A.'s offline lane — renders nothing; runs on-device Whisper (STT) +
 * Kokoro (TTS) via ExecuTorch when the Realtime socket is down.
 *
 * Always mounted so both models download/cache WHILE online (they can't be
 * fetched once the network is gone). When `offline` flips true: a 16 kHz mic
 * recorder + energy VAD segments speech; each utterance is transcribed and
 * answered STRICTLY from the Power Rangers archive (answerFromArchive — no
 * model knowledge, so the fallback is PR-only by construction), then spoken.
 * Typed questions arrive over offlineBus from the chat slate.
 *
 * ponytail: energy-gate VAD (RMS threshold + 800ms hangover), not a VAD
 * model — swap in useVAD/FSMN_VAD if false triggers become a problem.
 */
export function OrbOfflineFallback(props: {
  archiveRef: React.MutableRefObject<OrbArchive | null>;
}): null {
  const { archiveRef } = props;
  const offline = useUiStore((s) => s.offline);
  const stt = useSpeechToText({ model: WHISPER_TINY_EN });
  const sttReady = stt.isReady;
  const busyRef = useRef(false);

  // Shared Kokoro singleton — the SAME voice the online lane speaks with.
  useEffect(() => { void decaVoice.load((m) => console.log(m)); }, []);

  const speak = useRef(async (text: string) => { void text; });
  speak.current = async (text: string) => {
    useUiStore.getState().pushOrbLine(text);
    try {
      const waveform = await decaVoice.forward(text);
      const ctx = new AudioContext({ sampleRate: 24000 });
      const buffer = ctx.createBuffer(1, waveform.length, 24000);
      buffer.getChannelData(0).set(waveform);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.onEnded = () => { void ctx.close(); };
      source.start();
    } catch (e) {
      console.log('[Orb-offline] tts failed:', String(e));
    }
  };

  // Typed questions from the chat slate while offline.
  useEffect(() => {
    offlineBus.onSpeak((text) => { void speak.current(text); });
    return () => offlineBus.onSpeak(null);
  }, []);

  // Voice loop — only while offline.
  useEffect(() => {
    if (!offline || !sttReady) return;
    console.log('[Orb-offline] ACTIVE — on-device Whisper listening');
    if (!useUiStore.getState().greeted) {
      useUiStore.getState().markGreeted();
      void speak.current(DECA_GREETING);
    }

    const recorder = new AudioRecorder();
    let chunks: Float32Array[] = [];
    let speechChunks = 0;
    let silenceMs = 0;
    let inSpeech = false;
    let cancelled = false;

    const finalize = async () => {
      if (busyRef.current || speechChunks < 4) { chunks = []; speechChunks = 0; return; }
      busyRef.current = true;
      const total = chunks.reduce((n, c) => n + c.length, 0);
      const wave = new Float32Array(total);
      let o = 0;
      for (const c of chunks) { wave.set(c, o); o += c.length; }
      chunks = []; speechChunks = 0;
      try {
        const text = (await stt.transcribe(wave)).text?.trim();
        if (text && !cancelled) {
          console.log(`[Orb-offline] you: "${text}"`);
          useUiStore.getState().pushOrbLine(`› ${text}`);
          await speak.current(answerFromArchive(text, archiveRef.current));
        }
      } catch (e) {
        console.log('[Orb-offline] transcribe failed:', String(e));
      } finally {
        busyRef.current = false;
      }
    };

    recorder.onAudioReady({ sampleRate: 16000, bufferLength: 1600, channelCount: 1 }, (ev) => {
      const data = ev.buffer.getChannelData(0);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i]! * data[i]!;
      const rms = Math.sqrt(sum / data.length);
      const chunkMs = (data.length / 16000) * 1000;

      if (rms > 0.015) {
        inSpeech = true;
        silenceMs = 0;
        speechChunks++;
        chunks.push(new Float32Array(data));
      } else if (inSpeech) {
        silenceMs += chunkMs;
        chunks.push(new Float32Array(data));
        if (silenceMs > 800) {
          inSpeech = false;
          silenceMs = 0;
          void finalize();
        }
      }
    });
    void recorder.start();

    return () => {
      cancelled = true;
      void recorder.stop();
    };
  }, [offline, sttReady, stt, archiveRef]);

  useEffect(() => {
    if (sttReady) console.log('[Orb-offline] Whisper ready (cached on-device)');
  }, [sttReady]);

  return null;
}
