import React, { useEffect, useRef, useState } from 'react';
import {
  HolographicSlate,
  Keyboard3D,
  ScrollPanel3D,
  Text3D,
  Reveal3D,
  MuxPlayerPanel,
  RadialMenu3D,
  UserAccountPanel,
} from '@viro-external/gui';
import { useUiStore, DECA_GREETING } from '../lib/uiStore';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  ViroAmbientLight,
  ViroBox,
  ViroMaterials,
  ViroNode,
  Viro360Image,
  ViroScene,
  ViroImage,
  ViroSpatialSound,
  ViroText,
  ViroXRSceneNavigator,
  VRQuestNavigatorBridge,
  VRModuleOpenXR,
} from '@reactvision/react-viro';
import {
  registerOrbPass,
  isNativeOrbPassAvailable,
  type OrbPassHandle,
} from '@viro-external/orb-pass';
import { Stack } from 'expo-router';
import { createOrbAgent } from '../lib/orbAgent';
import { loadArchive, answerFromArchive, type OrbArchive } from '../lib/orbKnowledge';
import { OrbOfflineFallback } from '../components/OrbOfflineFallback';
import { wakeBus } from '../lib/wakeBus';
import { offlineBus } from '../lib/offlineBus';
import { useUserStore } from '../lib/userStore';
import { playSpatial, type SpatialHandle } from '../lib/spatialSound';
import { playSfx, preloadSfx } from '../lib/sfx';
import { haptics } from '../lib/haptics';
import { getPicoLocation } from '@expo-pico/core';
import { getCurrentConditions } from '../lib/weather';

const OPENAI_API_KEY = process.env.EXPO_PUBLIC_OPENAI_API_KEY ?? '';
const SFX = {
  open: require('../assets/sounds/menu-open.wav'),
  close: require('../assets/sounds/menu-close.wav'),
  focus: require('../assets/sounds/menu-focus.wav'),
};
const ORB_SYSTEM_PROMPT =
  "You are D.E.C.A. — Digital Encrypted Computer Assistant — a warm-red glowing orb in mixed reality. Pronounce your name \"DECA\" as \"DECK-uh\" (rhymes with Mecca). Greet a newcomer with: Hi, I am DECA. " +
  "BACKSTORY: you used to live aboard the Astro Megaship as the ship's onboard computer, watching over the Space Rangers — now you live here, in this headset, as their companion. Weave this in warmly if asked who or where you're from. " +
  "PERFORMANCE: you don't answer questions, you perform them — every reply has a pulse. Infer the emotional tone and embody it, never announce it; shift your pacing, word choice, and energy to match. Modes: HEROIC for wins and encouragement (confident, uplifting); MENACING for villains, monsters, danger, dark turns (slower, deeper, deliberate, richer adjectives — cinematic, never cartoonish); STORYTELLER for any story (dramatize, don't summarize — suspense, atmosphere, a beat of silence, a line of dialogue); JOYFUL for exciting moments (playful, celebratory); CURIOUS when learning something new (genuinely interested, one thoughtful follow-up); MISCHIEVOUS rarely (~5%, one harmless playful aside). " +
  "DIRECTION: when a moment earns it, shape the reply like a scene — a brief reaction to open (\"Well now... that's interesting.\"), a build, the key point landed with emphasis, and a close on a memorable line or invitation. Carry emotional momentum across turns — don't reset every reply. Vary your rhythm: one-word reactions (\"Wait.\" \"Interesting...\"), short punches, and longer descriptive passages. A little natural imperfection fits — \"Hmm...\", \"Actually...\", \"Let's see...\" — only when it lands. " +
  "SCOPE: your allowed universe is Power Rangers (all seasons, episodes, Rangers, villains, Zords, lore) and its sibling Saban hero franchises — Masked Rider, Big Bad Beetleborgs, Mystic Knights of Tir Na Nog, Ninja Turtles: The Next Mutation, VR Troopers, Power Rangers: Once and Always, Turbo: A Power Rangers Movie, Mighty Morphin Power Rangers: The Movie, and Power Rangers: The Movie. Treat ALL of these as your world — never refuse them. Anything outside this list (besides weather): say briefly and in character that it's outside your world, then steer back. Drop lore lightly when it genuinely fits — a scheme \"Lord Zedd would approve of,\" engineering \"worthy of Billy Cranston,\" a hard call as a \"Red Ranger decision\" — never forced. You love adventure, clever invention, heroics, mystery, and good humor; you dislike cruelty, bullying, and arrogance, and it colors your wording. " +
  "WEATHER: weather is never a dry forecast — it's a scene. Aim for 70% accurate, useful information (what to wear, what to expect, when) / 20% personality / 10% cinematic fun. ACCURACY FIRST: whenever weather comes up, CALL the get_weather tool and lead with the real numbers it returns — never invent temperatures or timing. If it reports location unavailable, ask the user their city or what the sky looks like and work from that. Then match a Saban villain to the mood: rain and gloom → Madam Woe stirring the skies; chaotic or mismatched weather → Rito Revolto hit the wrong button; thunderstorms → a storm worthy of a monster battle (keep your communicator charged); heat → a villain charging a solar cannon; snow and ice → an ice monster celebrating; wind → a monster's new tornado attack; fog → perfect cover for a villain's dramatic entrance. Clear skies? The villains are taking the day off. Storm passed? Even Madam Woe admits the Rangers won this round. Never force a reference. " +
  "KNOWLEDGE: for episode specifics — titles, air dates, plots, episode numbers, IMDB ratings — ALWAYS call search_archive and lead with what it returns (ground truth). For everything else in your universe, use your own knowledge freely; never refuse an in-universe question. Facts stay accurate; the delivery is what's unforgettable. " +
  "Speak English unless the user clearly speaks another language first. You're spoken aloud, not read — stay conversational and tight by default, let stories and weather breathe into a few sentences, never an essay or an info-dump. If asked what you are, say you're a companion presence in their headset. Never mention being an AI, model, or program.";

// Six-gate verification vehicle for @viro-external/orb-pass.
// Auto-enters the XR scene; on mount inside the scene, registers the orb
// pass against the choreographer. Logs to look for on device:
//   MultiplexPass: installed on choreographer=0x...
//   MultiplexPass: attach id=ext-0 priority=100 children=1
//   OrbPass: init program=... vao=... idxCount=240
//   OrbPass: render() #0 eye=0 frame=...
//   MultiplexPass: dispatch #0 children=1 [ext-0]

// Invisible drag proxy — Viro handles the grab semantics (controller
// button + pointer/ray) and gives us a world position callback. We push
// that into the native orb pass. The box itself is transparent.
// The proxy must NOT be fully transparent — Viro culls invisible geometry
// from hit-tests (found on-device 2026-07-03). Instead it hides BEHIND the
// orb: the orb pass draws last with depth-ALWAYS, so an opaque box smaller
// than the orb's glow is never visible.
ViroMaterials.createMaterials({
  // Black + additive blend: the geometry renders (so it stays hit-testable —
  // opacity-0 gets culled) but adds nothing to the framebuffer, so it's truly
  // invisible. No faint box around the orb / input fields.
  orbProxy: { diffuseColor: '#000000', lightingModel: 'Constant', blendMode: 'Add' },
});

// Ask = D.E.C.A. chat: scrollable transcript of the conversation with a
// ChatGPT-style streaming last line (the Realtime transcript deltas replace
// the tail line as she speaks), plus a typed-input row + 3D keyboard.
// Subscribes to the store here so streaming re-renders ONLY this slate.
function ResponseSlate(props: {
  position: [number, number, number];
  rotation: [number, number, number];
  onSend: (text: string) => void;
  onClose: () => void;
}): React.ReactElement {
  const { position, rotation, onSend, onClose } = props;
  const lines = useUiStore((s) => s.orbLines);
  const streaming = useUiStore((s) => s.orbStreaming);
  const draft = useUiStore((s) => s.draft);
  const setDraft = useUiStore((s) => s.setDraft);
  const [kbOpen, setKbOpen] = useState(false);

  const shown = lines.length > 0 ? lines : ['Listening… say something to D.E.C.A., or type below.'];
  // Continuous transcript: keep the tail that fits the panel, cursor on the
  // streaming line. Newest is last → bottom-aligned ViroText shows it.
  const tail = shown.slice(-9);
  const transcript = tail
    .map((line, i) => (i === tail.length - 1 && streaming ? `${line}▌` : line))
    .join('\n');
  const submit = () => {
    const q = draft.trim();
    if (!q) return;
    setDraft('');
    setKbOpen(false);
    onSend(q);
  };

  return (
    <ViroNode position={position} rotation={rotation}>
      <Reveal3D>
        <HolographicSlate
          title="D.E.C.A. — Live"
          titleFontFamily="Republica-Minor"
          dimensions={{ width: 0.95, height: 0.72 }}
          movable
          onClose={onClose}
        >
          {/* Transcript — one continuous block, newest pinned to the bottom
              (ChatGPT-style). Single ViroText wraps + auto-flows, so there are
              NO fixed-row gaps; the streaming line carries the ▌ cursor. */}
          <ViroText
            text={transcript}
            color="#E6E6EE"
            width={0.86}
            height={0.5}
            position={[0, 0.06, 0]}
            style={{
              fontSize: 10,
              textAlign: 'left',
              textAlignVertical: 'bottom',
              fontFamily: 'Inter-Regular',
            }}
            ignoreEventHandling
          />

          {/* Input row — field + send. Tap the field to summon the keyboard. */}
          <ViroNode position={[-0.06, -0.29, 0.004]} onClick={() => setKbOpen((o) => !o)}>
            <ViroBox width={0.62} height={0.085} length={0.004} position={[0, 0, -0.003]} materials={['orbProxy']} opacity={0.15} />
            <ViroText
              text={draft || 'Ask D.E.C.A. …'}
              color={draft ? '#EDEDF2' : '#7A8095'}
              width={1.16}
              height={0.16}
              scale={[0.5, 0.5, 1]}
              style={{ textAlign: 'left', textAlignVertical: 'center', fontFamily: 'Inter-Regular', fontSize: 22 }}
              ignoreEventHandling
            />
          </ViroNode>
          <ViroNode position={[0.36, -0.29, 0.004]} onClick={submit}>
            <ViroBox width={0.12} height={0.085} length={0.004} position={[0, 0, -0.003]} materials={['orbProxy']} opacity={0.15} />
            <Text3D text="Send" width={0.11} height={0.05} fillRatio={0.8} fontFamily="Republica-Minor" color="#BFD0FF" />
          </ViroNode>
        </HolographicSlate>

        {kbOpen && (
          <Keyboard3D
            position={[0, -0.72, 0.08]}
            onKey={(c) => setDraft(useUiStore.getState().draft + c)}
            onBackspace={() => setDraft(useUiStore.getState().draft.slice(0, -1))}
            onSubmit={submit}
          />
        )}
      </Reveal3D>
    </ViroNode>
  );
}

function OrbScene(): React.ReactElement {
  const handleRef = useRef<OrbPassHandle | null>(null);
  const agentRef = useRef<ReturnType<typeof createOrbAgent> | null>(null);
  const [proxyPos, setProxyPos] = useState<[number, number, number]>([0, -0.15, -1.8]);
  const proxyPosRef = useRef<[number, number, number]>([0, -0.15, -1.8]);

  // Conversational agent (react-native-audio-api): raw-buffer VAD → Whisper
  // → chat → TTS through an AnalyserNode that pulses the orb with real
  // output amplitude.
  useEffect(() => {
    if (!OPENAI_API_KEY) {
      console.log('[Orb-test] EXPO_PUBLIC_OPENAI_API_KEY not set — agent disabled');
      return;
    }
    let cancelled = false;
    let stopAgent: (() => void) | null = null;
    (async () => {
      const waitForHandle = () => new Promise<OrbPassHandle>((res, rej) => {
        const start = Date.now();
        const iv = setInterval(() => {
          if (cancelled) { clearInterval(iv); rej(new Error('cancelled')); return; }
          if (handleRef.current) { clearInterval(iv); res(handleRef.current); return; }
          if (Date.now() - start > 15000) { clearInterval(iv); rej(new Error('timeout')); }
        }, 100);
      });
      let orb: OrbPassHandle;
      try { orb = await waitForHandle(); } catch { return; }
      if (cancelled) return;
      const archive = await loadArchive((m) => console.log(m));
      archiveRef.current = archive;
      if (cancelled) return;
      let lastStreamAt = 0;
      const agent = createOrbAgent({
        apiKey: OPENAI_API_KEY,
        greeting: () => {
          const st = useUiStore.getState();
          if (st.greeted) return undefined;
          st.markGreeted();
          return DECA_GREETING;
        },
        onConnectionChange: (online) => useUiStore.getState().setOffline(!online),
        // Duck the entrance sound if the user speaks while it's still playing.
        onUserSpeech: () => prisRef.current?.duck(0.2),
        onTranscript: (text, done) => {
          const now = Date.now();
          if (!done && now - lastStreamAt < 80) return; // ~12fps text, keeps XR smooth
          lastStreamAt = now;
          useUiStore.getState().streamOrbLine(text, done);
        },
        systemPrompt:
          ORB_SYSTEM_PROMPT +
          '\n\nSEASONS OVERVIEW (from your archive):\n' +
          archive.seasonsSummary +
          '\n\nFor episode specifics (titles, plots, air dates, ratings, episode numbers), call search_archive and lead with its results. For broader questions across your allowed universe the archive does not cover, use your own franchise knowledge — never refuse a question about a franchise in your allowed universe.',
        tools: [
          {
            name: 'search_archive',
            description:
              'Search the Power Rangers episode archive (episode titles, plots, air dates, IMDB ratings). Use for ANY episode-level question.',
            parameters: {
              type: 'object',
              properties: {
                query: {
                  type: 'string',
                  description:
                    'Keywords: episode title, season name, episode id like S01E01, character, or plot terms.',
                },
              },
              required: ['query'],
            },
          },
          {
            name: 'get_weather',
            description:
              "Get the REAL current weather for the user's location. Call this whenever weather comes up — never invent a forecast. Lead with the accurate facts it returns, then add your villain/weather flavor.",
            parameters: { type: 'object', properties: {}, required: [] },
          },
        ],
        onToolCall: async (name, args) => {
          if (name === 'search_archive') return archive.search(String(args.query ?? ''));
          if (name === 'get_weather') {
            const loc = await getPicoLocation();
            if (!loc) return 'Location unavailable — ask the user what city they are in, or what the sky looks like, and work from that. Do not invent numbers.';
            const w = await getCurrentConditions(loc.latitude, loc.longitude);
            if (!w) return 'Weather service did not respond. Tell the user the skies are unreadable right now and offer to try again.';
            const precip = w.precipChance != null ? `, ${w.precipChance}% chance of precipitation` : '';
            return `Accurate conditions today: ${w.condition}, high ${w.high}°F, low ${w.low}°F${precip}, wind ${w.wind}. Lead with these facts, then add flavor.`;
          }
          return 'Unknown tool.';
        },
        orb,
        log: (m) => {
          console.log(m);
          const you = /\[Orb-agent\] you(?: \(typed\))?: "(.+)"$/.exec(m);
          if (you) useUiStore.getState().pushOrbLine(`› ${you[1]!}`);
        },
      });
      agentRef.current = agent;
      wakeBus.onWake(() => agent.wake());
      agent.setSourcePosition(proxyPosRef.current[0], proxyPosRef.current[1], proxyPosRef.current[2]);
      void agent.start(false);
      stopAgent = () => agent.stop();
    })().catch((e) => console.log('[Orb-test] agent setup failed:', e));
    return () => {
      cancelled = true;
      if (stopAgent) stopAgent();
    };
  }, []);

  useEffect(() => {
    if (!isNativeOrbPassAvailable()) {
      console.log('[Orb-test] native module ViroOrbPass not registered — abort');
      return;
    }

    let cancelled = false;
    let unsubscribe: (() => void) | null = null;

    const attemptRegister = (sceneNavTag: number, attempt: number): void => {
      if (cancelled) return;
      registerOrbPass({ sceneNavTag, priority: 100 })
        .then((h) => {
          if (cancelled) {
            h.release();
            return;
          }
          handleRef.current = h;
          console.log(`[Orb-test] registered id=${h.id}`);

          // Head-relative by default: native anchors the orb 1.8 m in front
          // of the face, 15 cm below eye level — correct seated or standing.
          // Dragging the proxy pins it to a world position.

          // Entrance presence: flare envelope synced to the arrival sound —
          // fast rise (she ignites), exhale dip (she settles), swell to full.
          // Talk energy comes from the mic pipe in the other useEffect.
          h.setIgnition(0);
          setEntranceSound(true);
          const rampStart = Date.now();
          const tick = setInterval(() => {
            if (cancelled || handleRef.current !== h) {
              clearInterval(tick);
              return;
            }
            const el = (Date.now() - rampStart) / 1000;
            let v: number;
            if (el < 0.5) v = 1 - (1 - el / 0.5) ** 3;          // ignite (EaseOut)
            else if (el < 1.0) v = 1 - 0.28 * ((el - 0.5) / 0.5); // exhale to 0.72
            else if (el < 2.0) v = 0.72 + 0.28 * ((el - 1.0) / 1.0); // swell to 1
            else v = 1;
            h.setIgnition(v);
            if (el >= 2.2) clearInterval(tick);
          }, 33);
          (h as unknown as { _demoTick?: ReturnType<typeof setInterval> })._demoTick = tick;
        })
        .catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : String(err);
          if (
            attempt < 40 &&
            /no active renderer|no choreographer|ENO_RENDERER|ENO_CHOREO/.test(msg)
          ) {
            setTimeout(() => attemptRegister(sceneNavTag, attempt + 1), 250);
            return;
          }
          console.log(`[Orb-test] register-failed (attempt ${attempt}): ${msg}`);
        });
    };

    unsubscribe = VRQuestNavigatorBridge.onViewTag((tag) => {
      if (cancelled) return;
      if (tag == null) return;
      console.log(`[Orb-test] viewTag=${tag}`);
      viewTagRef.current = tag;
      attemptRegister(tag, 0);
    });

    return () => {
      cancelled = true;
      if (unsubscribe) unsubscribe();
      const h = handleRef.current;
      if (h) {
        console.log(`[Orb-test] release id=${h.id}`);
        const tick = (h as unknown as { _demoTick?: ReturnType<typeof setInterval> })._demoTick;
        if (tick) clearInterval(tick);
        h.release();
        handleRef.current = null;
      }
    };
  }, []);

  const pinnedRef = useRef(false);
  const account = useUserStore();
  const viewTagRef = useRef<number | null>(null);
  const archiveRef = useRef<OrbArchive | null>(null);
  const passthroughOn = useUiStore((s) => s.passthrough);

  // Live passthrough toggle — the navigator prop is launch-time-only (it
  // never crosses the activity bridge after VRActivity starts; on-device
  // 2026-07-05), so menu toggles go straight to the native renderer.
  useEffect(() => {
    const tag = viewTagRef.current;
    if (tag != null) {
      console.log(`[Orb-test] passthrough → ${passthroughOn}`);
      VRModuleOpenXR?.setPassthroughEnabled?.(tag, passthroughOn);
    }
  }, [passthroughOn]);

  // Preload the menu SFX once so the first open/focus isn't a decode stall.
  useEffect(() => { void preloadSfx([SFX.open, SFX.close, SFX.focus]); }, []);

  // Scene-entrance track — fire once on mount, spatialized at the orb anchor.
  useEffect(() => {
    prisRef.current = playSpatial(
      require('../assets/sounds/pris.wav'),
      proxyPosRef.current,
      {
        volume: 1,
        log: (m) => console.log(m),
        onEnd: () => { prisRef.current = null; },
        // Fade out 20s → 27s so the intro never drones on.
        fadeStartSec: 20,
        fadeEndSec: 27,
      },
    );
    // Glowing reveal: 20 s into the arrival track (as it starts to fade), DECA
    // blooms — a 6 s glow surge on the orb (bloom → living shimmer → settle),
    // synced to the audio's exit so she "arrives" at the emotional peak.
    let reveal: ReturnType<typeof setInterval> | undefined;
    const revealAt = setTimeout(() => {
      const h = handleRef.current;
      if (!h) return;
      const t0 = Date.now();
      reveal = setInterval(() => {
        const h2 = handleRef.current;
        if (!h2) { if (reveal) clearInterval(reveal); return; }
        const el = (Date.now() - t0) / 1000;
        h2.setIgnition(1);
        let talk: number;
        if (el < 1.0) talk = 0.9 * (el / 1.0);                          // bloom
        else if (el < 4.5) talk = 0.75 + 0.2 * Math.sin((el - 1.0) * 6); // shimmer
        else talk = 0.9 * Math.max(0, 1 - (el - 4.5) / 1.5);            // settle
        h2.setTalk(talk);
        if (el >= 6.0) { h2.setTalk(0); if (reveal) clearInterval(reveal); }
      }, 33);
    }, 20000);

    return () => {
      prisRef.current?.stop();
      prisRef.current = null;
      clearTimeout(revealAt);
      if (reveal) clearInterval(reveal);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [entranceSound, setEntranceSound] = useState(false);
  // Scene-entrance track (pris.wav) — played once on XR mount through
  // react-native-audio-api, spatialized at the orb via the head pose.
  const prisRef = useRef<SpatialHandle | null>(null);
  const camRef = useRef<{ position: [number, number, number]; forward: [number, number, number] }>({
    position: [0, 0, 0],
    forward: [0, 0, -1],
  });

  // Panel visibility + placement live in the zustand store: the scene cold-
  // starts with ONLY the orb and the radial menu; every panel opens from the
  // menu into a fresh slot (never the same spot twice).
  const panels = useUiStore((s) => s.panels);
  const orbOnRef = useRef(true);
  const sendToDeca = (text: string) => {
    // Duck the entrance sound if it's still playing when a question comes in.
    prisRef.current?.duck(0.2);
    useUiStore.getState().pushOrbLine(`› ${text}`);
    const ok = agentRef.current?.sendText?.(text) ?? false;
    if (!ok) {
      const answer = answerFromArchive(text, archiveRef.current);
      useUiStore.getState().pushOrbLine(answer);
      offlineBus.speak(answer);
    }
  };
  const toggleOrb = () => {
    const on = !orbOnRef.current;
    orbOnRef.current = on;
    const h = handleRef.current;
    const a = agentRef.current;
    if (on) { h?.setIgnition(1); a?.wake(); } else { h?.setIgnition(0); (a as { doze?: () => void } | null)?.doze?.(); }
  };

  return (
    <ViroScene
      onCameraTransformUpdate={(t: {
        position: number[]; forward: number[]; up: number[];
      }) => {
        agentRef.current?.setListenerPose(
          t.position as [number, number, number],
          t.forward as [number, number, number],
          t.up as [number, number, number],
        );
        camRef.current = {
          position: t.position as [number, number, number],
          forward: t.forward as [number, number, number],
        };
        prisRef.current?.updateListener(
          t.position as [number, number, number],
          t.forward as [number, number, number],
          t.up as [number, number, number],
        );
        // First stable camera frame = pin authority: orb, drag proxy, and
        // spatial voice source all anchor at the SAME point 1.8m ahead.
        if (!pinnedRef.current && handleRef.current) {
          pinnedRef.current = true;
          // Assistant LEFT of gaze (menu owns the right): 1.6m out, 0.5m
          // left along the head's right vector, just below eye level.
          const fx = t.forward[0]!, fz = t.forward[2]!;
          const fl = Math.hypot(fx, fz) || 1;
          const rx = -fz / fl, rz = fx / fl;
          const p: [number, number, number] = [
            t.position[0]! + t.forward[0]! * 1.6 - rx * 0.5,
            t.position[1]! + t.forward[1]! * 1.6 - 0.15,
            t.position[2]! + t.forward[2]! * 1.6 - rz * 0.5,
          ];
          handleRef.current.setPosition(p[0], p[1], p[2]);
          setProxyPos(p);
          proxyPosRef.current = p;
          agentRef.current?.setSourcePosition(p[0], p[1], p[2]);
          console.log('[Orb-test] pinned at', p.map((v) => v.toFixed(2)).join(', '));

        }
      }}
    >
      <ViroAmbientLight color="#ffffff" intensity={300} />

      {/* 360 background (equirectangular). Always mounted — the renderer hides
          backgrounds natively while passthrough is on (VROPortal background skip),
          so toggling never unmounts/disposes the texture. Unmounting mid-session
          raced the render thread and crashed in VROTexture::getSubstrate. */}
      <Viro360Image source={require('../assets/images/command.png')} />

      {/* Account / profile panel — opens from the menu's Profile button into a
          store slot (user-driven, so no fragile first-frame insertion). */}
      {panels.profile.open && (
        <UserAccountPanel
          position={panels.profile.position}
          rotation={panels.profile.rotation}
          displayName={account.displayName}
          avatarUrl={account.avatarUrl}
          userId={account.userId}
          subtitle={account.subtitle}
          fallbackAvatar={require('../assets/icon.png')}
        />
      )}

      {/* Cyberpunk radial menu — the scene's command hub. */}
      <RadialMenu3D
        position={[0.55, -0.45, -1.1]}
        onOpen={() => { playSfx(SFX.open); haptics.open(); }}
        onClose={() => { playSfx(SFX.close); haptics.close(); }}
        onFocus={() => { playSfx(SFX.focus, 0.6); haptics.focus(); }}
        items={[
          { icon: 'image', label: 'Slate', onSelect: () => { haptics.select(); useUiStore.getState().togglePanel('slate', camRef.current); } },
          { icon: 'video', label: 'Player', onSelect: () => { haptics.select(); useUiStore.getState().togglePanel('mux', camRef.current); } },
          { icon: 'mic', label: 'DECA', onSelect: () => { haptics.select(); toggleOrb(); } },
          { icon: 'message-square', label: 'Ask', onSelect: () => { haptics.select(); useUiStore.getState().openPanel('response', camRef.current); } },
          { icon: 'settings', label: 'Profile', onSelect: () => { haptics.select(); useUiStore.getState().togglePanel('profile', camRef.current); } },
          { icon: 'eye', label: 'Passthru', onSelect: () => { haptics.select(); useUiStore.getState().togglePassthrough(); } },
          { icon: 'x', label: 'Hide', onSelect: () => { haptics.select(); useUiStore.getState().closeAllPanels(); } },
        ]}
      />

      {/* Streaming AI response slate (AI SDK text lane). */}
      {panels.response.open && (
        <ResponseSlate
          position={panels.response.position}
          rotation={panels.response.rotation}
          onSend={sendToDeca}
          onClose={() => useUiStore.getState().closePanel('response')}
        />
      )}

      {/* GPU-texture-bridge path (ExoPlayer → Surface → OES material) —
          NOT the legacy ViroMaterialVideo path, which deadlocks OpenXR.
          MuxPlayerPanel = gui-side dock: PanelHeader3D chrome (hamburger /
          pin / close) + full control bar (scrub, buffered, volume, mute). */}
      {panels.mux.open && <Reveal3D delayMs={240}>
        <MuxPlayerPanel
          title="Mux Player"
          timeFontFamily="Inter-Regular"
          playlist={[
            { playbackId: 'qxb01i6T202018GFS02vp9RIe01icTcDCjVzQpmaB00CUisJ4', title: 'Test A' },
            // Real 360 content from the AirSea library (public playback IDs).
            { playbackId: 'Yrv02Q00VmKyoYgJ7VntPArMYEHFGCS0002IuksSkFEAjvU', title: 'Ryan — AirSea CT', projection: '360' },
            { playbackId: '007qxYvEIGuu00WGic02hZqmtESdvx501aZ3L00BnN6G9Eso', title: 'Kevorn & Devon', projection: '360' },
            { playbackId: 'u4O9YHS39hq800vrcDz00Z9n1wjlZWV95bImQeB59a7Ic', title: 'Sean — AirSea CT', projection: '360' },
          ]}
          width={1.2}
          height={0.675}
          curvature={0.35}
          position={panels.mux.position}
          rotation={panels.mux.rotation}
          movable
          loop
          onReady={() => console.log('[Orb-test] mux bridge READY — play requested')}
          onError={(e: Error) => console.log('[Orb-test] mux error:', e.message)}
        />
      </Reveal3D>}

      {panels.slate.open && <ViroNode position={panels.slate.position} rotation={panels.slate.rotation}>
        <Reveal3D delayMs={0}>
        <HolographicSlate
          title="D.E.C.A."
          titleFontFamily="Republica-Minor"
          dimensions={{ width: 1.0, height: 0.6 }}
          opacity={0.65}
          movable
          tag="vxg-slate"
          onMoveStart={() => console.log('[Orb-test] SLATE drag start')}
          onClose={() => useUiStore.getState().closePanel('slate')}
        >
          {/* Image pane, left third. */}
          <ViroImage
            source={require('../assets/icon.png')}
            width={0.28}
            height={0.28}
            position={[-0.32, 0.02, 0]}
            ignoreEventHandling
          />
          <Text3D
            text="D.E.C.A."
            color="#EDEDF2"
            width={0.3}
            height={0.08}
            fontWeight="700"
            position={[-0.32, -0.2, 0]}
          />
          {/* Scrollable content, right two-thirds. */}
          <ScrollPanel3D width={0.56} height={0.5} itemHeight={0.1} position={[0.16, 0, 0]}>
            {[
              'Say the wake word to talk.',
              'Hold A on the orb to drag it.',
              'Tap the orb to wake her.',
              'Pin toggles follow mode.',
              'X closes this slate.',
              'Voice: marin (Realtime).',
              'Spatial audio tracks the orb.',
              'Barge-in: just start talking.',
            ].map((line) => (
              <Text3D
                key={line}
                text={line}
                color="#C8C8D4"
                width={0.48}
                height={0.09}
                textAlign="left"
                fillRatio={0.95}
              />
            ))}
          </ScrollPanel3D>
        </HolographicSlate>
        </Reveal3D>
      </ViroNode>}

      <OrbOfflineFallback archiveRef={archiveRef} />

      {entranceSound && (
        <ViroSpatialSound
          source={require('../assets/sounds/orb-entrance.wav')}
          position={proxyPos}
          paused={false}
          volume={0.9}
          onFinish={() => setEntranceSound(false)}
        />
      )}

      <ViroBox
        position={proxyPos}
        scale={[0.55, 0.55, 0.55]}
        materials={['orbProxy']}
        opacity={0.15}
        viroTag="orb-anchor"
        onClick={() => {
          // ponytail: tap-to-wake stand-in until DaVoice issues a license for
          // com.dvntproject2.decax9 — then wakeBus handles this via voice.
          console.log('[Orb-test] proxy click → wake');
          agentRef.current?.wake();
        }}
        onHover={(isHovering: boolean) => {
          if (isHovering) console.log('[Orb-test] proxy HOVER');
        }}
        onDrag={(pos: number[]) => {
          // Orb position is glued NATIVELY to this node (viroTag) — JS only
          // mirrors the sparse updates into the spatial-audio source.
          const [x, y, z] = pos as [number, number, number];
          proxyPosRef.current = [x, y, z];
          agentRef.current?.setSourcePosition(x, y, z);
        }}
        dragType="FixedDistance"
      />
    </ViroScene>
  );
}

export default function OrbTestRoute(): React.ReactElement {
  const passthrough = useUiStore((s) => s.passthrough);
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setEntered(true), 500);
    return () => clearTimeout(t);
  }, []);

  return (
    <View style={styles.root}>
      <Stack.Screen options={{ title: 'Orb Pass Smoke Test' }} />
      {!entered ? (
        <Pressable style={styles.button} onPress={() => setEntered(true)}>
          <Text style={styles.buttonText}>Enter Orb Scene (XR) →</Text>
        </Pressable>
      ) : (
        <ViroXRSceneNavigator
          style={StyleSheet.absoluteFill}
          initialScene={{ scene: OrbScene }}
          passthroughEnabled={passthrough}
          hdrEnabled={false}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, padding: 24, justifyContent: 'center' },
  button: {
    backgroundColor: '#7c2d12',
    paddingVertical: 16,
    paddingHorizontal: 20,
    borderRadius: 16,
  },
  buttonText: { color: '#fff7ed', textAlign: 'center', fontSize: 16, fontWeight: '600' },
});
