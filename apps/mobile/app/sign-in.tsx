import { useState } from 'react';
import { ActivityIndicator, Button, StyleSheet, Text, View } from 'react-native';
import { signIn, useSession } from '../src/session.ts';
import { useTheme } from '../src/theme.ts';

export default function SignIn() {
  const theme = useTheme();
  const session = useSession();
  const [pending, setPending] = useState(false);
  const notice = session.kind === 'signed-out' ? session.notice : undefined;
  return (
    <View style={[styles.center, { backgroundColor: theme.bg }]}>
      <Text style={[styles.title, { color: theme.text }]}>Artifacts</Text>
      <Text style={[styles.lead, { color: theme.text2 }]}>Inicia sesión con tu cuenta para ver tus artefactos y los que compartieron contigo.</Text>
      {notice && <Text accessibilityRole="alert" selectable style={[styles.notice, { color: theme.danger }]}>{notice}</Text>}
      {pending ? <ActivityIndicator color={theme.text3} /> : <Button testID="sign-in" title="Iniciar sesión" color={theme.accent} onPress={() => { setPending(true); void signIn().finally(() => setPending(false)); }} />}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 },
  title: { fontSize: 32, fontWeight: '600' },
  lead: { textAlign: 'center' },
  notice: { textAlign: 'center' },
});
