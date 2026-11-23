import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { restoreSession, useSession } from '../src/session.ts';

export default function RootLayout() {
  const session = useSession();
  useEffect(() => { void restoreSession(); }, []);
  if (session.kind === 'checking') return null;
  const signedIn = session.kind === 'signed-in';
  return (
    <>
      <StatusBar style="auto" />
      <Stack>
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="artifact/[id]" options={{ title: 'Artefacto', headerTransparent: false }} />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="sign-in" options={{ headerShown: false }} />
        </Stack.Protected>
        <Stack.Screen name="oauth/callback" options={{ headerShown: false }} />
        <Stack.Screen name="prototype-read" options={{ headerShown: false }} />
      </Stack>
    </>
  );
}
