import { Tabs } from 'expo-router';
import { Button } from 'react-native';
import { signOut } from '../../src/session.ts';
import { useTheme } from '../../src/theme.ts';

export default function TabsLayout() {
  const theme = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerRight: () => <Button title="Cerrar sesión" color={theme.accent} onPress={() => void signOut()} />,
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
      <Tabs.Screen name="search" options={{ title: 'Buscar' }} />
    </Tabs>
  );
}
