import { StyleSheet, Text, View } from 'react-native';

export default function Search() {
  return (
    <View style={styles.center}>
      <Text>Aquí podrás buscar en el contenido de tus artefactos.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
});
