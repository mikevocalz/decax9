import '../global.css';
import { useCallback } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Stack, router } from 'expo-router';

import { useDecaWakeWord } from '@/hooks/useDecaWakeWord';

export const unstable_settings = {
  initialRouteName: '(tabs)',
};

export default function RootLayout() {
  const onWake = useCallback(() => {
    // ponytail: opens the modal as the assistant entry point; swap for STT/chime when ready.
    router.navigate('/modal');
  }, []);

  useDecaWakeWord(onWake);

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
