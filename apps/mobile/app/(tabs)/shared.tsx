import { StyleSheet, Text, View } from 'react-native';

export default function Shared() {
  return (
    <View style={styles.center}>
      <Text>Aquí verás los artefactos que otras personas comparten contigo.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
});
