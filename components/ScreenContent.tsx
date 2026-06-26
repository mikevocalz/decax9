import React from 'react';
import { Text, View } from '@/tw';

import { EditScreenInfo } from './EditScreenInfo';

interface ScreenContentProps {
  title: string;
  path: string;
  children?: React.ReactNode;
}

export const ScreenContent: React.FC<ScreenContentProps> = ({ title, path, children }) => {
  return (
    <View className="items-center flex-1 justify-center bg-white">
      <Text className="text-xl font-bold">{title}</Text>
      <View className="h-px my-7 w-4/5 bg-gray-200" />
      <EditScreenInfo path={path} />
      {children}
    </View>
  );
};
