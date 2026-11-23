import { Link, Tabs } from 'expo-router';
import { Button } from 'react-native';
import { signOut } from '../../src/session.ts';

export default function TabsLayout() {
  return (
    <Tabs screenOptions={{ headerLeft: () => <Link href="/prototype-read" style={{ color: '#1e66f5', marginLeft: 16 }}>Prototipo lectura</Link>, headerRight: () => <Button title="Cerrar sesión" onPress={() => void signOut()} /> }}>
      <Tabs.Screen name="index" options={{ title: 'Biblioteca' }} />
      <Tabs.Screen name="shared" options={{ title: 'Compartidos conmigo' }} />
      <Tabs.Screen name="search" options={{ title: 'Buscar' }} />
    </Tabs>
  );
}
