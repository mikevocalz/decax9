import { View } from '@/tw';

interface ContainerProps {
  children: React.ReactNode;
}

export const Container: React.FC<ContainerProps> = ({ children }) => {
  return <View className="flex flex-1 p-safe bg-white">{children}</View>;
};
