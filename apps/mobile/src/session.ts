import * as AuthSession from 'expo-auth-session';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import { protectedResourceMetadataSchema } from '@yargote/artifacts-contracts/http';

WebBrowser.maybeCompleteAuthSession();

export const resource = 'https://artifacts-api.yersonargotev.workers.dev';
const redirectUri = 'com.sparkydevs.artifacts:/oauth/callback';
const scopes = ['openid', 'profile', 'offline_access', 'artifacts:read', 'artifacts:write', 'artifacts:publish'];

type Registration = { issuer: string; clientId: string };
type Tokens = { accessToken: string; refreshToken?: string; expiresAt: number };
type Provider = { issuer: string; discovery: AuthSession.DiscoveryDocument };

async function provider(): Promise<Provider> {
  const response = await fetch(`${resource}/.well-known/oauth-protected-resource`);
  if (!response.ok) throw new Error(`Resource metadata failed with HTTP ${response.status}`);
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
  if (!response.ok) throw new Error(`Client registration failed with HTTP ${response.status}`);
  const registered: { client_id: string } = await response.json();
  await SecureStore.setItemAsync('registration', JSON.stringify({ issuer, clientId: registered.client_id } satisfies Registration));
  return registered.client_id;
}

async function save(response: AuthSession.TokenResponse, previousRefreshToken?: string): Promise<Tokens> {
  const refreshToken = response.refreshToken ?? previousRefreshToken;
  const tokens: Tokens = { accessToken: response.accessToken, expiresAt: (response.issuedAt + (response.expiresIn ?? 0)) * 1000, ...(refreshToken ? { refreshToken } : {}) };
  await SecureStore.setItemAsync('tokens', JSON.stringify(tokens));
  return tokens;
}

export async function signedIn(): Promise<boolean> {
  return (await readJson<Tokens>('tokens')) !== undefined;
}

export async function signIn(): Promise<void> {
  const current = await provider();
  const client = await clientId(current);
  const request = new AuthSession.AuthRequest({ clientId: client, redirectUri, scopes, usePKCE: true, extraParams: { resource } });
  const result = await request.promptAsync(current.discovery);
  if (result.type !== 'success') throw new Error(result.type === 'error' ? result.error?.message ?? 'Authorization failed' : `Sign-in ended: ${result.type}`);
  const tokens = await AuthSession.exchangeCodeAsync({ clientId: client, code: result.params.code!, redirectUri, extraParams: { code_verifier: request.codeVerifier!, resource } }, current.discovery);
  await save(tokens);
}

export async function signOut(): Promise<void> {
  await SecureStore.deleteItemAsync('tokens');
}

let refreshing: Promise<Tokens> | undefined;

// One refresh at a time: the provider rotates refresh tokens.
export async function accessToken(): Promise<string> {
  const tokens = await readJson<Tokens>('tokens');
  if (!tokens) throw new Error('Not signed in');
  if (tokens.expiresAt > Date.now() + 30_000) return tokens.accessToken;
  const refreshToken = tokens.refreshToken;
  if (!refreshToken) throw new Error('Session expired');
  refreshing ??= (async () => {
    const current = await provider();
    const response = await AuthSession.refreshAsync({ clientId: await clientId(current), refreshToken, extraParams: { resource } }, current.discovery);
    return save(response, refreshToken);
  })().finally(() => { refreshing = undefined; });
  return (await refreshing).accessToken;
}
