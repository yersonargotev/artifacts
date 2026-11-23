import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { restoreSession, useSession } from '../src/session.ts';
import { useTheme } from '../src/theme.ts';

export default function RootLayout() {
  const session = useSession();
  const theme = useTheme();
  useEffect(() => { void restoreSession(); }, []);
  if (session.kind === 'checking') return null;
  const signedIn = session.kind === 'signed-in';
  return (
    <>
      <StatusBar style="auto" />
      <Stack>
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="artifact/[id]" options={{ title: 'Artefacto', headerTransparent: false, headerStyle: { backgroundColor: theme.bgChrome }, headerTintColor: theme.text, contentStyle: { backgroundColor: theme.bg } }} />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="sign-in" options={{ headerShown: false }} />
        </Stack.Protected>
        <Stack.Screen name="oauth/callback" options={{ headerShown: false }} />
      </Stack>
    </>
  );
}
