import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

export default function ArtifactDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <View style={styles.center}>
      <Text selectable>{id}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
});
