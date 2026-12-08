import AsyncStorage from '@react-native-async-storage/async-storage';
import * as AuthSession from 'expo-auth-session';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import { useSyncExternalStore } from 'react';
import { HttpError } from '@yargote/artifacts-client';
import { protectedResourceMetadataSchema } from '@yargote/artifacts-contracts/http';
import { createLastSeenCache } from './cache.ts';
import { refreshNotice, SessionEnded, signInNotice, type Session, type SignInFailure } from './session-state.ts';
import { createSessionStore, type Tokens } from './session-store.ts';

WebBrowser.maybeCompleteAuthSession();

export const resource = process.env.EXPO_PUBLIC_ARTIFACTS_API_URL ?? 'https://artifacts-api.sparkydevs.com';
export const publicationOrigin = process.env.EXPO_PUBLIC_ARTIFACTS_VIEW_URL ?? 'https://artifacts-view.yersonargotev.workers.dev';
const redirectUri = 'com.sparkydevs.artifacts:/oauth/callback';
const scopes = ['openid', 'profile', 'offline_access', 'artifacts:read', 'artifacts:write', 'artifacts:publish'];

// Cached reads hold the signed-in user's data, so they live and die with the session. Tokens stay in SecureStore only.
export const lastSeen = createLastSeenCache(AsyncStorage);

type Registration = { issuer: string; clientId: string };
type Provider = { issuer: string; discovery: AuthSession.DiscoveryDocument };

const store = createSessionStore({ secrets: SecureStore, storage: AsyncStorage, cache: lastSeen, refresh, revoke });

export const { session, accessToken, remember } = store;
export const restoreSession = store.restore;
export const endSession = store.end;

export function useSession(): Session {
  return useSyncExternalStore(store.subscribe, store.session);
}

export async function provider(): Promise<Provider> {
  const response = await fetch(`${resource}/.well-known/oauth-protected-resource`);
  if (!response.ok) throw new HttpError(response.status, 'invalid_response', `Resource metadata failed with HTTP ${response.status}`);
  const metadata = protectedResourceMetadataSchema.parse(await response.json());
  if (metadata.resource !== resource) throw new Error('Resource metadata does not match the API URL');
  const issuer = metadata.authorization_servers[0]!;
  return { issuer, discovery: await AuthSession.fetchDiscoveryAsync(issuer) };
}

async function readJson<T>(key: string): Promise<T | undefined> {
  const value = await SecureStore.getItemAsync(key);
  return value === null ? undefined : JSON.parse(value);
}

// The app registers itself the way the CLI does: a public native client with PKCE and a private-use redirect scheme.
async function clientId({ issuer, discovery }: Provider): Promise<string> {
  const saved = await readJson<Registration>('registration');
  if (saved?.issuer === issuer) return saved.clientId;
  if (!discovery.registrationEndpoint) throw new Error('The authorization server does not allow client registration');
  const response = await fetch(discovery.registrationEndpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      client_name: 'Artifacts mobile', application_type: 'native', token_endpoint_auth_method: 'none',
      redirect_uris: [redirectUri], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], scope: scopes.join(' '),
    }),
  });
  if (!response.ok) throw new HttpError(response.status, 'invalid_response', `Client registration failed with HTTP ${response.status}`);
  const registered: { client_id: string } = await response.json();
  await SecureStore.setItemAsync('registration', JSON.stringify({ issuer, clientId: registered.client_id } satisfies Registration));
  return registered.client_id;
}

function tokensOf(response: AuthSession.TokenResponse, previousRefreshToken?: string): Tokens {
  const refreshToken = response.refreshToken ?? previousRefreshToken;
  return { accessToken: response.accessToken, expiresAt: (response.issuedAt + (response.expiresIn ?? 0)) * 1000, ...(refreshToken ? { refreshToken } : {}) };
}

function signInFailure(error: unknown): SignInFailure {
  if (error instanceof AuthSession.ResponseError) return { kind: 'refused', code: error.code, ...(error.description ? { description: error.description } : {}) };
  if (error instanceof HttpError) return error.status === 0 ? { kind: 'unreachable' } : { kind: 'refused', code: error.code };
  // React Native's fetch rejects with a TypeError when the network fails.
  return error instanceof TypeError ? { kind: 'unreachable' } : { kind: 'refused', code: 'unexpected_error' };
}

export async function signIn(): Promise<void> {
  try {
    const current = await provider();
    const client = await clientId(current);
    const request = new AuthSession.AuthRequest({ clientId: client, redirectUri, scopes, usePKCE: true, extraParams: { resource } });
    // A shared authentication session keeps the sign-in server's cookie after the app signs out, so the next sign-in would continue as the same account. Android ignores this option.
    const result = await request.promptAsync(current.discovery, { preferEphemeralSession: true });
    if (result.type === 'error') {
      const code = result.params.error ?? result.error?.code ?? 'authorization_failed';
      const description = result.params.error_description ?? result.error?.description;
      return endSession(signInNotice({ kind: 'refused', code, ...(description ? { description } : {}) }));
    }
    if (result.type !== 'success') return endSession(signInNotice({ kind: 'dismissed' }));
    const tokens = await AuthSession.exchangeCodeAsync({ clientId: client, code: result.params.code!, redirectUri, extraParams: { code_verifier: request.codeVerifier!, resource } }, current.discovery);
    await store.signedIn(tokensOf(tokens));
  } catch (error) {
    await endSession(signInNotice(signInFailure(error)));
  }
}

export function signOut(): Promise<void> {
  return endSession();
}

// Revoking the refresh token ends the grant behind it, like the CLI's logout. Access tokens already issued stay valid until they expire.
async function revoke(refreshToken: string): Promise<void> {
  const current = await provider();
  await AuthSession.revokeAsync({ clientId: await clientId(current), token: refreshToken, tokenTypeHint: AuthSession.TokenTypeHint.RefreshToken }, current.discovery);
}

async function refresh(refreshToken: string): Promise<Tokens> {
  try {
    const current = await provider();
    const response = await AuthSession.refreshAsync({ clientId: await clientId(current), refreshToken, extraParams: { resource } }, current.discovery);
    return tokensOf(response, refreshToken);
  } catch (error) {
    if (error instanceof AuthSession.TokenError) throw new SessionEnded(refreshNotice({ code: error.code, ...(error.description ? { description: error.description } : {}) }));
    if (error instanceof HttpError) throw error;
    // Without a network the refresh cannot tell whether the session is still valid, so the screen shows what it last saw instead of signing out.
    throw new HttpError(0, 'network_error', 'The sign-in server could not be reached', {}, { cause: error });
  }
}

