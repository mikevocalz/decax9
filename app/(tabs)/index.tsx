import { useState } from 'react';
import { Image } from 'react-native';
import { Link, Stack } from 'expo-router';
import { Pressable, Text, View } from '@/tw';
import { login, isAccountAvailable } from '@expo-pico/account';
import { useUserStore } from '@/lib/userStore';
import { syncPicoAccount } from '@/lib/usePicoAccount';

export default function Home() {
  const account = useUserStore();
  const [connecting, setConnecting] = useState(false);

  const connect = async () => {
    if (!isAccountAvailable()) return;
    setConnecting(true);
    try {
      await login();
    } catch {
      // login cancelled / failed — the store keeps the last-known state
    } finally {
      setConnecting(false);
      // Re-read the profile after a login attempt → store updates the UI.
      void syncPicoAccount();
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: 'D.E.C.A.', headerShown: false }} />
      <View className="flex-1 bg-neutral-950 p-6">
        {/* PICO account info — top-right, updates the moment the store changes. */}
        <View className="mt-2 flex-row items-center justify-end gap-3">
          <View className="items-end">
            <Text className="text-base font-bold text-rose-50">{account.displayName}</Text>
            {account.userId ? (
              <Text className="font-mono text-[10px] text-rose-300/60">{account.userId}</Text>
            ) : null}
            <Text className="text-xs text-rose-300/70">{account.subtitle}</Text>
          </View>
          {account.avatarUrl ? (
            <Image
              source={{ uri: account.avatarUrl }}
              className="h-12 w-12 rounded-full border-2 border-rose-500/60"
            />
          ) : (
            <View className="h-12 w-12 items-center justify-center rounded-full border-2 border-rose-500/40 bg-rose-950">
              <Text className="text-lg font-bold text-rose-200">
                {account.displayName.slice(0, 1).toUpperCase()}
              </Text>
            </View>
          )}
        </View>

        {/* Buttons: rounded-2xl, max 600 wide, identical 64px height, centered. */}
        <View className="flex-1 items-center justify-center">
          <Link href="/orb-test" asChild>
            <Pressable className="h-16 w-full max-w-[600px] items-center justify-center rounded-2xl bg-rose-800 px-5 active:opacity-80">
              <Text className="text-center text-lg font-semibold text-rose-50">
                Enter D.E.C.A. World (XR) →
              </Text>
            </Pressable>
          </Link>

          {/* Connect PICO account — logo full-height on the left, text right. */}
          <Pressable
            onPress={connect}
            disabled={connecting}
            className="mt-4 h-16 w-full max-w-[600px] flex-row items-center rounded-2xl bg-white pl-3 pr-4 active:opacity-80"
          >
            {/* Full-height logo (button height is fixed, so it can't stretch it). */}
            <Image
              source={require('@/assets/images/PICO_Logo.png')}
              resizeMode="contain"
              style={{ height: '100%', width: 72 }}
            />
            <Text className="flex-1 text-center text-base font-semibold text-neutral-900">
              {connecting ? 'Connecting…' : 'Connect PICO Account'}
            </Text>
          </Pressable>
        </View>
      </View>
    </>
  );
}
