import '../global.css';
import { useCallback } from 'react';
import { LogBox } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Stack, router } from 'expo-router';
import { initExecutorch } from 'react-native-executorch';
import { ExpoResourceFetcher } from 'react-native-executorch-expo-resource-fetcher';

// ExecuTorch needs its resource-fetcher adapter registered ONCE, before any
// model (Whisper / Kokoro) loads — otherwise every load throws
// "ResourceFetcher adapter is not initialized" (on-device 2026-07-05).
initExecutorch({ resourceFetcher: ExpoResourceFetcher });

// LogBox dialogs bind to whichever activity is front; when MainActivity ⇄
// VRActivity swap, LogBoxModule.hide() removes a DecorView that's no longer
// attached and HARD-CRASHES the process (on-device 2026-07-04). Errors still
// reach the Metro terminal — the in-headset overlay is lethal, not useful.
LogBox.ignoreAllLogs(true);

import { useDecaWakeWord } from '@/hooks/useDecaWakeWord';
import { wakeBus } from '@/lib/wakeBus';
import { useSyncPicoAccount } from '@/lib/usePicoAccount';

export const unstable_settings = {
  initialRouteName: '(tabs)',
};

export default function RootLayout() {
  const onWake = useCallback(() => {
    console.log('[deca-wakeword] WAKE');
    wakeBus.fire();
  }, []);

  useDecaWakeWord(onWake);
  // Sync the PICO profile into the persisted user store once, app-wide.
  useSyncPicoAccount();

  return (
    <SafeAreaProvider>
      <Stack>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="modal" options={{ presentation: 'modal' }} />
        <Stack.Screen name="orb" options={{ headerShown: false }} />
      </Stack>
    </SafeAreaProvider>
  );
}
