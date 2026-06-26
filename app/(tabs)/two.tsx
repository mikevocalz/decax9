import { Stack } from 'expo-router';
import { View } from '@/tw';
import { ScreenContent } from '@/components/ScreenContent';

export default function TabTwo() {
  return (
    <>
      <Stack.Screen options={{ title: 'Tab Two' }} />
      <View className="flex-1 p-6">
        <ScreenContent path="app/(tabs)/two.tsx" title="Tab Two" />
      </View>
    </>
  );
}
