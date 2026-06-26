import { Text, View } from '@/tw';

interface EditScreenInfoProps {
  path: string;
}

export const EditScreenInfo: React.FC<EditScreenInfoProps> = ({ path }) => {
  const title = 'Open up the code for this screen:';
  const description =
    'Change any of the text, save the file, and your app will automatically update.';

  return (
    <View>
      <View className="items-center mx-12">
        <Text className="text-lg leading-6 text-center">{title}</Text>
        <View className="rounded-md px-1 my-2">
          <Text>{path}</Text>
        </View>
        <Text className="text-lg leading-6 text-center">{description}</Text>
      </View>
    </View>
  );
};
