import { Link, Stack } from 'expo-router';
import { Pressable, Text, View } from '@/tw';
import { ScreenContent } from '@/components/ScreenContent';

export default function Home() {
  return (
    <>
      <Stack.Screen options={{ title: 'Tab One' }} />
      <View className="flex-1 p-6">
        <ScreenContent path="app/(tabs)/index.tsx" title="Tab One" />
        <Link href="/orb" asChild>
          <Pressable className="mt-6 rounded-2xl bg-rose-900 px-5 py-4 active:opacity-80">
            <Text className="text-center text-base font-semibold text-rose-50">
              Enter D.E.C.A. Orb (XR) →
            </Text>
          </Pressable>
        </Link>
      </View>
    </>
  );
}
