import { Tabs } from 'expo-router';
import { Alert, Pressable, StyleSheet, Text } from 'react-native';
import { signOut } from '../../src/session.ts';
import { useTheme } from '../../src/theme.ts';

const openAccount = () => Alert.alert('Cuenta', undefined, [
  { text: 'Cancelar', style: 'cancel' },
  { text: 'Cerrar sesión', style: 'destructive', onPress: () => void signOut() },
]);

function AccountButton() {
  const theme = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Cuenta" hitSlop={8} onPress={openAccount} style={styles.account}>
      <Text style={[styles.label, { color: theme.accent }]}>Cuenta</Text>
    </Pressable>
  );
}

export default function TabsLayout() {
  const theme = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerRight: () => <AccountButton />,
        headerStyle: { backgroundColor: theme.bgChrome },
        headerTintColor: theme.text,
        tabBarStyle: { backgroundColor: theme.bgChrome, borderTopColor: theme.border },
        tabBarActiveTintColor: theme.accent,
        tabBarInactiveTintColor: theme.text3,
        sceneStyle: { backgroundColor: theme.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Leer' }} />
      <Tabs.Screen name="shared" options={{ title: 'Compartidos conmigo' }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  account: { paddingHorizontal: 16 },
  label: { fontSize: 16 },
});
