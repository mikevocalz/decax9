import FontAwesome from '@expo/vector-icons/FontAwesome';

// ponytail: FontAwesome doesn't accept className; inline style is the shortest path.
export const TabBarIcon = (props: {
  name: React.ComponentProps<typeof FontAwesome>['name'];
  color: string;
}) => {
  return <FontAwesome size={28} style={{ marginBottom: -3 }} {...props} />;
};
