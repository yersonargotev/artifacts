import { useState } from 'react';
import { Link } from 'expo-router';
import { ActivityIndicator, Button, StyleSheet, Text, View } from 'react-native';
import { signIn, useSession } from '../src/session.ts';

export default function SignIn() {
  const session = useSession();
  const [pending, setPending] = useState(false);
  const notice = session.kind === 'signed-out' ? session.notice : undefined;
  return (
    <View style={styles.center}>
      <Text style={styles.title}>Artifacts</Text>
      <Text style={styles.lead}>Inicia sesión con tu cuenta para ver tus artefactos y los que compartieron contigo.</Text>
      {notice && <Text accessibilityRole="alert" selectable style={styles.notice}>{notice}</Text>}
      {pending ? <ActivityIndicator /> : <Button title="Iniciar sesión" onPress={() => { setPending(true); void signIn().finally(() => setPending(false)); }} />}
      <Link href="/prototype-read" style={styles.prototype}>Prototipo lectura</Link>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 },
  title: { fontSize: 32, fontWeight: '600' },
  lead: { textAlign: 'center' },
  notice: { color: '#b00020', textAlign: 'center' },
  prototype: { color: '#1e66f5', marginTop: 24 },
});
