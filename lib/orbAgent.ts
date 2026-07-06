/**
 * Orb conversational agent — OpenAI Realtime API over one WebSocket.
 *
 * True full-duplex conversation: mic pcm streams up continuously, the model's
 * voice streams back as pcm16@24k deltas, server VAD segments turns, and
 * barge-in is native (speech_started while she talks → cancel + flush).
 *
 * Audio I/O: react-native-audio-api. Mic via AudioRecorder.onAudioReady raw
 * Float32 buffers → int16 base64 → input_audio_buffer.append. Playback via
 * scheduled AudioBufferSourceNodes on a running clock; the analyser drives
 * the orb pulse with real output amplitude; StereoPanner+Gain spatialize the
 * voice at the orb's world position (ponytail: HRTF PannerNode when audio-api
 * ships it).
 */

import { AudioContext, AudioRecorder, AudioManager } from 'react-native-audio-api';
import { decaVoice, type VoiceStream } from './decaVoice';
import type { OrbPassHandle } from '@viro-external/orb-pass';

const REALTIME_URL = 'wss://api.openai.com/v1/realtime?model=gpt-realtime';
const VOICE = 'marin';
const SAMPLE_RATE = 24000;

export interface AgentTool {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

interface AgentOpts {
  apiKey: string;
  systemPrompt: string;
  orb: OrbPassHandle;
  log?: (msg: string) => void;
  /** Realtime function tools (e.g. archive search). */
  tools?: AgentTool[];
  onToolCall?: (name: string, args: Record<string, unknown>) => string | Promise<string>;
  /** Spoken once when the session first comes up ("Hi, I'm DECA…").
   *  A getter is resolved at greet time — return undefined to skip (e.g.
   *  the offline lane already introduced her). */
  greeting?: string | (() => string | undefined);
  /** Fires on ws connect (true) / drop (false) — drives the offline fallback. */
  onConnectionChange?: (online: boolean) => void;
  /** Streaming transcript of what she's saying: partials, then done=true. */
  onTranscript?: (text: string, done: boolean) => void;
}

export function createOrbAgent(opts: AgentOpts) {
  const log = opts.log ?? (() => {});
  let running = false;
  let ws: WebSocket | null = null;
  let assistantSpeaking = false;
  let activeResponseId: string | null = null;
  let greeted = false;
  let transcriptBuf = '';
  let voiceStream: VoiceStream | null = null;
  void decaVoice.load(log); // kick the model download/cache immediately

  // Wake-word gating: while asleep the mic uplink is suppressed (session
  // stays connected — wake is instant). Awake window extends on any
  // conversational activity, then dozes.
  let awake = false;
  let dozeTimer: ReturnType<typeof setTimeout> | null = null;
  const AWAKE_WINDOW_MS = 30_000;
  function extendAwake(): void {
    if (dozeTimer) clearTimeout(dozeTimer);
    dozeTimer = setTimeout(() => {
      awake = false;
      opts.orb.setListen?.(0);
      log('[Orb-agent] dozing — say the wake word');
    }, AWAKE_WINDOW_MS);
  }

  // ── audio plumbing ───────────────────────────────────────────────────────
  const recorder = new AudioRecorder();
  const ctx = new AudioContext({ sampleRate: SAMPLE_RATE });

  // Spatial chain (stereo pan + inverse-distance gain; see header note).
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  const spatialGain = ctx.createGain();
  const stereoPan = ctx.createStereoPanner();
  analyser.connect(spatialGain);
  spatialGain.connect(stereoPan);
  stereoPan.connect(ctx.destination);
  const srcPos: [number, number, number] = [0, 0, -1.8];

  // Streaming playback clock: schedule each delta right after the previous.
  let playHead = 0;
  const scheduled: Array<{ src: ReturnType<AudioContext['createBufferSource']> }> = [];
  // Precomputed loudness envelope, sample-accurate against the audio clock.
  // AnalyserNode time-domain reads return zeros on Android (react-native-audio-api
  // 0.13.1), so loudness comes from the PCM we already decode per chunk.
  const talkEnv: Array<{ t: number; v: number }> = [];

  function playFloat32(wave: Float32Array): void {
    const n = wave.length;
    if (n === 0) return;
    const buf = ctx.createBuffer(1, n, SAMPLE_RATE);
    buf.getChannelData(0).set(wave);
    scheduleBuffer(buf);
  }

  function playPcmDelta(b64: string): void {
    // base64 → Int16 → Float32 AudioBuffer @24k mono.
    const bin = globalThis.atob(b64);
    const n = bin.length / 2;
    if (n === 0) return;
    const buf = ctx.createBuffer(1, n, SAMPLE_RATE);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < n; i++) {
      const lo = bin.charCodeAt(i * 2);
      const hi = bin.charCodeAt(i * 2 + 1);
      let v = (hi << 8) | lo;
      if (v >= 0x8000) v -= 0x10000;
      ch[i] = v / 0x8000;
    }
    scheduleBuffer(buf);
  }

  function scheduleBuffer(buf: ReturnType<AudioContext['createBuffer']>): void {
    const ch = buf.getChannelData(0);
    const n = ch.length;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(analyser);
    const startAt = Math.max(ctx.currentTime + 0.02, playHead);
    src.start(startAt);
    // RMS per ~50ms window, timestamped on the audio clock.
    const win = Math.floor(SAMPLE_RATE * 0.05);
    for (let off = 0; off < n; off += win) {
      const end = Math.min(n, off + win);
      let sum = 0;
      for (let i = off; i < end; i++) sum += ch[i]! * ch[i]!;
      talkEnv.push({ t: startAt + off / SAMPLE_RATE, v: Math.min(1, Math.sqrt(sum / (end - off)) * 4) });
    }
    if (talkEnv.length > 400) talkEnv.splice(0, talkEnv.length - 400);
    playHead = startAt + n / SAMPLE_RATE;
    scheduled.push({ src });
    if (scheduled.length > 64) scheduled.splice(0, scheduled.length - 64);
  }

  function flushPlayback(): void {
    for (const { src } of scheduled) {
      try { src.stop(); } catch { /* already ended */ }
    }
    scheduled.length = 0;
    playHead = 0;
    talkEnv.length = 0;
    opts.orb.setTalk(0);
  }

  // Orb pulse from real output amplitude while she speaks; mic rms otherwise.
  // EMA-smoothed before crossing to native: the JS thread runs this timer in
  // bursts under load, so raw values arrive as steps — the native envelope
  // needs a pre-smoothed signal to glide.
  let talkEma = 0;
  const pulseTimer = setInterval(() => {
    if (!running) return;
    if (assistantSpeaking) {
      const now = ctx.currentTime;
      let v = 0;
      while (talkEnv.length > 0 && talkEnv[0]!.t <= now) {
        v = talkEnv.shift()!.v;
      }
      if (v > 0 || talkEnv.length === 0) {
        talkEma = talkEma * 0.6 + v * 0.4;
        opts.orb.setTalk(talkEma);
      }
    }
  }, 40);

  // ── mic uplink ───────────────────────────────────────────────────────────
  let micChunks = 0;
  recorder.onAudioReady({ sampleRate: SAMPLE_RATE, bufferLength: 1200, channelCount: 1 }, (ev) => {
    if (!running || !awake || ws?.readyState !== WebSocket.OPEN) return;
    const data = ev.buffer.getChannelData(0);

    // Orb shimmer while the USER talks (only when she's quiet).
    if (!assistantSpeaking) {
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i]! * data[i]!;
      talkEma = talkEma * 0.75 + Math.min(1, Math.sqrt(sum / data.length) * 10) * 0.25;
      opts.orb.setTalk(talkEma);
    }

    // Float32 → pcm16 LE → base64.
    let bin = '';
    for (let i = 0; i < data.length; i++) {
      const s = Math.max(-1, Math.min(1, data[i]!));
      const v = s < 0 ? s * 0x8000 : s * 0x7fff;
      const u = v < 0 ? v + 0x10000 : v;
      bin += String.fromCharCode(u & 0xff, (u >> 8) & 0xff);
    }
    ws.send(JSON.stringify({ type: 'input_audio_buffer.append', audio: globalThis.btoa(bin) }));
    if (++micChunks % 400 === 0) log(`[Orb-agent] uplink alive (${micChunks} chunks)`);
  });

  // ── Realtime session ─────────────────────────────────────────────────────
  function connect(): void {
    // RN WebSocket supports a headers dict as the third arg.
    ws = new WebSocket(REALTIME_URL, [], {
      headers: { Authorization: `Bearer ${opts.apiKey}` },
    } as never);

    ws.onopen = () => {
      ws?.send(
        JSON.stringify({
          type: 'session.update',
          session: {
            type: 'realtime',
            instructions: opts.systemPrompt,
            ...(opts.tools?.length
              ? { tools: opts.tools.map((t) => ({ type: 'function', ...t })), tool_choice: 'auto' }
              : {}),
            output_modalities: ['text'],
            audio: {
              input: {
                format: { type: 'audio/pcm', rate: SAMPLE_RATE },
                turn_detection: { type: 'server_vad' },
                noise_reduction: { type: 'near_field' },
                // Transcribe the user's speech so what they ASK appears in the
                // chat slate. gpt-realtime-whisper is OpenAI's current streaming
                // STT purpose-built for the Realtime API (low-latency, transcribes
                // as you speak) — newer than whisper-1 / gpt-4o-transcribe here.
                transcription: { model: 'gpt-realtime-whisper' },
              },
              output: {
                format: { type: 'audio/pcm', rate: SAMPLE_RATE },
                voice: VOICE,
              },
            },
          },
        }),
      );
    };

    ws.onmessage = (msg) => {
      const ev = JSON.parse(msg.data as string) as { type: string; [k: string]: unknown };
      switch (ev.type) {
        case 'session.updated':
          log('[Orb-agent] realtime session live — talk anytime');
          opts.onConnectionChange?.(true);
          if (!greeted) {
            const g = typeof opts.greeting === 'function' ? opts.greeting() : opts.greeting;
            if (g) {
              greeted = true;
              ws?.send(JSON.stringify({
                type: 'response.create',
                response: { instructions: `Say exactly, warmly: "${g}"` },
              }));
            }
          }
          break;
        case 'input_audio_buffer.speech_started':
          if (assistantSpeaking) {
            // Barge-in: cancel her response and cut playback instantly.
            log('[Orb-agent] barge-in');
            if (activeResponseId) {
              ws?.send(JSON.stringify({ type: 'response.cancel', response_id: activeResponseId }));
            }
            voiceStream?.cancel();
            voiceStream = null;
            flushPlayback();
            assistantSpeaking = false;
          }
          break;
        case 'response.created':
          activeResponseId = (ev as { response: { id: string } }).response.id;
          break;
        case 'response.output_audio.delta':
          if (!assistantSpeaking) opts.orb.setListen?.(0);
          assistantSpeaking = true;
          extendAwake();
          playPcmDelta((ev as { delta: string }).delta);
          break;
        case 'response.output_text.delta': {
          const delta = (ev as unknown as { delta?: string }).delta ?? '';
          if (!assistantSpeaking) {
            assistantSpeaking = true;
            opts.orb.setListen?.(0);
            voiceStream = decaVoice.startStream(playFloat32, () => {
              voiceStream = null;
              const tailMs = Math.max(0, (playHead - ctx.currentTime) * 1000);
              setTimeout(() => {
                if (voiceStream) return; // a new response already started
                assistantSpeaking = false;
                opts.orb.setTalk(0);
                if (awake) opts.orb.setListen?.(1);
              }, tailMs + 100);
            }, log);
          }
          extendAwake();
          transcriptBuf += delta;
          voiceStream?.push(delta);
          opts.onTranscript?.(transcriptBuf, false);
          break;
        }
        case 'response.output_text.done': {
          const full = (ev as unknown as { text?: string }).text ?? transcriptBuf;
          transcriptBuf = '';
          voiceStream?.end();
          opts.onTranscript?.(full, true);
          log(`[Orb-agent] orb: "${full}"`);
          break;
        }
        case 'response.output_audio_transcript.delta':
          transcriptBuf += (ev as unknown as { delta?: string }).delta ?? '';
          opts.onTranscript?.(transcriptBuf, false);
          break;
        case 'response.output_audio_transcript.done': {
          const full = (ev as { transcript?: string }).transcript ?? transcriptBuf;
          transcriptBuf = '';
          opts.onTranscript?.(full, true);
          log(`[Orb-agent] orb: "${full}"`);
          break;
        }
        case 'conversation.item.input_audio_transcription.completed':
          log(`[Orb-agent] you: "${(ev as { transcript?: string }).transcript ?? ''}"`);
          break;
        case 'response.output_item.done': {
          const item = (ev as { item?: { type?: string; name?: string; call_id?: string; arguments?: string } }).item;
          if (item?.type === 'function_call' && item.call_id && opts.onToolCall) {
            extendAwake();
            log(`[Orb-agent] tool ${item.name}(${item.arguments ?? '{}'})`);
            let args: Record<string, unknown> = {};
            try { args = JSON.parse(item.arguments ?? '{}'); } catch { /* raw string query fallback */ }
            Promise.resolve(opts.onToolCall(item.name ?? '', args))
              .then((output) => {
                ws?.send(JSON.stringify({
                  type: 'conversation.item.create',
                  item: { type: 'function_call_output', call_id: item.call_id, output },
                }));
                ws?.send(JSON.stringify({ type: 'response.create' }));
              })
              .catch((e) => log(`[Orb-agent] tool failed: ${String(e)}`));
          }
          break;
        }
        case 'response.done': {
          activeResponseId = null;
          // Voice-lane responses finish via the synth stream's onEnd (text
          // arrives well before Kokoro is done). Only tool-call-only or
          // empty responses end here.
          if (!voiceStream) {
            const tailMs = Math.max(0, (playHead - ctx.currentTime) * 1000);
            setTimeout(() => {
              if (voiceStream) return;
              assistantSpeaking = false;
              opts.orb.setTalk(0);
              if (awake) opts.orb.setListen?.(1);
            }, tailMs + 100);
          }
          break;
        }
        case 'error':
          log(`[Orb-agent] error: ${JSON.stringify((ev as { error: unknown }).error)}`);
          break;
        default:
          break;
      }
    };

    ws.onerror = () => log('[Orb-agent] ws error');
    ws.onclose = () => {
      opts.onConnectionChange?.(false);
      if (running) {
        log('[Orb-agent] ws closed — reconnecting in 1s');
        setTimeout(connect, 1000);
      }
    };
  }

  // ── public surface ───────────────────────────────────────────────────────
  return {
    setSourcePosition: (x: number, y: number, z: number) => {
      srcPos[0] = x; srcPos[1] = y; srcPos[2] = z;
    },
    setListenerPose: (
      pos: [number, number, number],
      fwd: [number, number, number],
      up: [number, number, number],
    ) => {
      const dx = srcPos[0] - pos[0];
      const dy = srcPos[1] - pos[1];
      const dz = srcPos[2] - pos[2];
      const dist = Math.max(Math.sqrt(dx * dx + dy * dy + dz * dz), 0.001);
      const rx = fwd[1] * up[2] - fwd[2] * up[1];
      const ry = fwd[2] * up[0] - fwd[0] * up[2];
      const rz = fwd[0] * up[1] - fwd[1] * up[0];
      stereoPan.pan.value = Math.max(-1, Math.min(1, (dx * rx + dy * ry + dz * rz) / dist));
      spatialGain.gain.value = Math.min(1, 2 / Math.max(dist, 2));
    },
    /** Typed input — she answers aloud, same lane as voice. */
    sendText: (text: string) => {
      if (!ws || ws.readyState !== 1) return false;
      log(`[Orb-agent] you (typed): "${text}"`);
      ws.send(JSON.stringify({
        type: 'conversation.item.create',
        item: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] },
      }));
      ws.send(JSON.stringify({ type: 'response.create' }));
      extendAwake();
      return true;
    },
    /** Wake-word hit: open the conversation window. */
    wake: () => {
      if (!running) return;
      const wasAsleep = !awake;
      awake = true;
      opts.orb.setListen?.(1);
      extendAwake();
      if (wasAsleep) log('[Orb-agent] AWAKE — listening');
    },
    start: async (startAwake = false) => {
      if (running) return;
      const perm = await AudioManager.requestRecordingPermissions();
      if (perm !== 'Granted') {
        log(`[Orb-agent] mic permission: ${perm} — agent disabled`);
        return;
      }
      running = true;
      awake = startAwake;
      connect();
      await recorder.start();
      log(`[Orb-agent] started (REALTIME, voice=${VOICE}, ${startAwake ? 'awake' : 'asleep — say the wake word'})`);
    },
    stop: () => {
      running = false;
      clearInterval(pulseTimer);
      flushPlayback();
      ws?.close();
      ws = null;
      void recorder.stop();
      void ctx.close();
    },
  };
}
