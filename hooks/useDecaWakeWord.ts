import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { check, PERMISSIONS, request, RESULTS } from 'react-native-permissions';
import {
  createKeyWordRNBridgeInstance,
  type KeyWordRNBridgeInstance,
} from 'react-native-wakeword';

const CONFIG = {
  id: 'deca',
  // ponytail: interim phrase is "Hey Look Deep" — the only real .dm on disk
  // (the expo-davoice zip has LFS pointers, not models). Swap when the
  // custom "Hey DECA" model arrives.
  modelName: 'hey_lookdeep.dm',
  // 0.999 needed a near-perfect close utterance to fire. 0.9 is responsive
  // without false-triggering on ambient speech.
  threshold: 0.9,
  bufferCnt: 3,
} as const;

// ponytail: read from EXPO_PUBLIC_* so the key isn't hardcoded; required at runtime.
const LICENSE_KEY = process.env.EXPO_PUBLIC_DAVOICE_LICENSE ?? '';

async function ensureMicPermission() {
  const p =
    Platform.OS === 'ios' ? PERMISSIONS.IOS.MICROPHONE : PERMISSIONS.ANDROID.RECORD_AUDIO;
  const status = await check(p);
  if (status === RESULTS.GRANTED) return true;
  return (await request(p)) === RESULTS.GRANTED;
}

export function useDecaWakeWord(onWake: () => void) {
  const onWakeRef = useRef(onWake);
  onWakeRef.current = onWake;

  const instanceRef = useRef<KeyWordRNBridgeInstance | null>(null);
  const listenerRef = useRef<{ remove?: () => void } | null>(null);
  const startedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      if (Platform.OS === 'web') return;
      if (!LICENSE_KEY) {
        console.warn('[deca-wakeword] EXPO_PUBLIC_DAVOICE_LICENSE is empty; skipping.');
        return;
      }
      if (!(await ensureMicPermission())) return;
      if (cancelled || startedRef.current) return;
      startedRef.current = true;

      const instance = await createKeyWordRNBridgeInstance(CONFIG.id, false);
      instanceRef.current = instance;

      await instance.createInstance(CONFIG.modelName, CONFIG.threshold, CONFIG.bufferCnt);

      listenerRef.current = instance.onKeywordDetectionEvent(() => {
        console.log('[deca-wakeword] DETECTED');
        onWakeRef.current();
      });

      const licensed = await instance.setKeywordDetectionLicense(LICENSE_KEY);
      if (!licensed) {
        console.error('[deca-wakeword] DaVoice license rejected');
        return;
      }

      await instance.startKeywordDetection(CONFIG.threshold);
      console.log(`[deca-wakeword] listening for "${CONFIG.modelName}"`);
    })().catch((e) => console.error('[deca-wakeword] init failed:', e));

    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && startedRef.current) {
        instanceRef.current?.startKeywordDetection(CONFIG.threshold).catch(() => {});
      }
    });

    return () => {
      cancelled = true;
      sub.remove();
      listenerRef.current?.remove?.();
      instanceRef.current?.stopKeywordDetection().catch(() => {});
    };
  }, []);
}
