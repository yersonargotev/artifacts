import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { useColorScheme } from 'react-native';
import { restoreSession, useSession } from '../src/session.ts';
import { loadAppearance } from '../src/use-appearance.ts';

export default function RootLayout() {
  const session = useSession();
  const [appearanceLoaded, setAppearanceLoaded] = useState(false);
  const dark = useColorScheme() === 'dark';
  useEffect(() => {
    void restoreSession();
    // A forced scheme applied after the first frame would flash the system one.
    void loadAppearance().finally(() => setAppearanceLoaded(true));
  }, []);
  if (session.kind === 'checking' || !appearanceLoaded) return null;
  const signedIn = session.kind === 'signed-in';
  return (
    <>
      <StatusBar style="auto" />
      {/* The screens' automatic status bar style reads the trait once, so it misses a scheme the app forces later. */}
      <Stack screenOptions={{ statusBarStyle: dark ? 'light' : 'dark' }}>
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="settings" options={{ headerShown: false, presentation: 'formSheet', sheetGrabberVisible: true, sheetAllowedDetents: 'fitToContents' }} />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="sign-in" options={{ headerShown: false }} />
        </Stack.Protected>
        <Stack.Screen name="oauth/callback" options={{ headerShown: false }} />
      </Stack>
    </>
  );
}
