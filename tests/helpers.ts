import assert from 'node:assert/strict';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { serve } from '@hono/node-server';
import { eq } from 'drizzle-orm';
import { openDatabase } from '../packages/db/src/index.ts';
import { migrateDatabase } from '../packages/db/src/migrate.ts';
import { createAuth } from '../apps/auth/src/auth.ts';
import { createAuthApp } from '../apps/auth/src/http.ts';
import { createArtifactStore } from '../packages/artifacts/src/index.ts';
import type { Actor, Snapshot } from '../packages/contracts/src/index.ts';
import { canonicalJson, sha256 } from '../packages/contracts/src/serialization.ts';
import { revisionMetadata } from '../packages/artifacts/src/revision.ts';
import { storageQuotaBytes } from '../packages/artifacts/src/limits.ts';
import { artifact, artifactRevision } from '../packages/db/src/schema.ts';
import { createMcpApp } from '../apps/mcp/src/http.ts';
import { createArtifactRestApp } from '../packages/rest/src/index.ts';
import { createEmailSender } from '../packages/config/src/email-sender-node.ts';
import { createResourceApp } from '../apps/mcp/src/app.ts';

export async function fixture(options: { dashboard?: string; publishOrigin?: string; transport?: 'mcp' | 'rest' | 'combined'; resourcePath?: string; apiResource?: boolean; emailCode?: boolean; invitations?: boolean; allowGuests?: boolean; rateLimit?: boolean } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'artifacts-identity-'));
  const url = `file:${join(directory, 'identity.db')}`;
  await migrateDatabase(url);
  const connection = await openDatabase({ url });
  let authHandler: (request: Request, bindings?: { incoming: { socket: { remoteAddress?: string } } }) => Promise<Response> = async () => new Response(null, { status: 503 });
  let mcpHandler = authHandler;
  let dropMethod: string | undefined;
  const authServer = serve({ fetch: (request, bindings) => authHandler(request, bindings), hostname: '127.0.0.1', port: 0 });
  const mcpServer = serve({ fetch: async (request, bindings) => {
    const response = await mcpHandler(request);
    if (request.method === dropMethod && response.ok) { dropMethod = undefined; bindings.outgoing.destroy(); }
    return response;
  }, hostname: '127.0.0.1', port: 0 });
  await Promise.all([once(authServer, 'listening'), once(mcpServer, 'listening')]);
  const authAddress = authServer.address();
  const mcpAddress = mcpServer.address();
  assert(authAddress && typeof authAddress === 'object');
  assert(mcpAddress && typeof mcpAddress === 'object');
  const origin = `http://127.0.0.1:${authAddress.port}`;
  const emailSink = options.emailCode || options.invitations ? join(directory, 'email.jsonl') : undefined;
  const config = { access: { ownerEmail: 'owner@example.test', allowGuests: options.allowGuests ?? false }, ...(options.emailCode && emailSink ? { email: { transport: 'file' as const, ownerEmail: 'owner@example.test', path: emailSink } } : {}), origin, issuer: `${origin}/api/auth`, secret: randomBytes(32).toString('base64url'), resource: `http://127.0.0.1:${mcpAddress.port}${options.resourcePath ?? '/mcp'}`, dashboard: options.dashboard ?? 'http://localhost:4321' };
  const resourceConfig = { ...config, apiResource: options.apiResource ? new URL(config.resource).origin : undefined };
  const auth = createAuth(connection.db, resourceConfig, true);
  const password = randomBytes(24).toString('base64url');
  const owner = await auth.api.signUpEmail({ body: { name: 'Test owner', email: 'owner@example.test', password } });
  const signIn = await auth.api.signInEmail({ body: { email: 'owner@example.test', password }, returnHeaders: true });
  const cookie = signIn.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ');
  const headers = new Headers({ cookie });
  const resourceClient = await auth.api.adminCreateOAuthClient({ headers, body: { client_name: 'Resource introspection', application_type: 'native', redirect_uris: ['http://127.0.0.1/unused'], token_endpoint_auth_method: 'client_secret_basic', grant_types: ['authorization_code'], response_types: ['code'], scope: 'openid profile' } });
  assert(resourceClient.client_secret);
  const mcpOptions = { issuer: config.issuer, resource: config.resource, apiResource: resourceConfig.apiResource, clientId: resourceClient.client_id, clientSecret: resourceClient.client_secret };
  const authApp = createAuthApp(connection.db, resourceConfig);
  authHandler = authApp;
  const createResource = options.transport === 'rest' ? createArtifactRestApp : options.transport === 'combined' ? createResourceApp : createMcpApp;
  const handlerConfig = options.transport === 'rest' ? { ...mcpOptions, resource: resourceConfig.apiResource ?? config.resource } : mcpOptions;
  const store = createArtifactStore(connection.db, { access: config.access, publishOrigin: options.publishOrigin ?? 'https://published.example.test', sendInvitation: createEmailSender(emailSink && options.invitations ? { EMAIL_TRANSPORT: 'file', EMAIL_FILE_PATH: emailSink } : {}, origin) });
  // A proof that seeds more data through the API than one user may write in a minute turns the per-user rate limit off.
  if (options.rateLimit === false) store.throttle = async () => {};
  mcpHandler = createResource(handlerConfig, store);
  return {
    ...connection, emailSink, databaseUrl: url, auth, config: resourceConfig, mcpOptions, ownerId: owner.user.id, cookie, password,
    setAuthHandler(handler: typeof authHandler) { authHandler = handler; },
    setResourceHandler(handler: typeof mcpHandler) { mcpHandler = handler; },
    resourceHandler: mcpHandler, authHandler: authApp,
    dropNextResourceResponse(method: string) { dropMethod = method; },
    async close() {
      if ('closeAllConnections' in authServer) authServer.closeAllConnections();
      if ('closeAllConnections' in mcpServer) mcpServer.closeAllConnections();
      await Promise.all([new Promise<void>((resolve) => authServer.close(() => resolve())), new Promise<void>((resolve) => mcpServer.close(() => resolve()))]);
      await authApp.drain();
      if ('drain' in authHandler && typeof authHandler.drain === 'function') await authHandler.drain();
      connection.client.close();
      await rm(directory, { recursive: true, force: true });
    },
  };
}

export async function grant(app: { config: { origin: string; issuer: string; resource: string }; cookie: string }, scope = 'openid profile offline_access artifacts:read', clientId?: string) {
  const registration = clientId ? undefined : await fetch(`${app.config.issuer}/oauth2/register`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: 'Identity integration', redirect_uris: ['http://127.0.0.1:49999/callback'], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }),
  });
  if (registration) assert.equal(registration.status, 201, `registration status ${registration.status}`);
  const registered = registration ? await registration.json() as { client_id: string; application_type: string } : { client_id: clientId!, application_type: 'native' };
  assert.equal(registered.application_type, 'native');
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const redirectUri = 'http://127.0.0.1:49998/callback';
  const parameters = new URLSearchParams({ client_id: registered.client_id, redirect_uri: redirectUri, response_type: 'code', scope, state: randomBytes(16).toString('hex'), code_challenge: challenge, code_challenge_method: 'S256', resource: app.config.resource });
  const authorization = await fetch(`${app.config.issuer}/oauth2/authorize?${parameters}`, { headers: { cookie: app.cookie, accept: 'text/html', 'sec-fetch-mode': 'navigate' }, redirect: 'manual' });
  assert.equal(authorization.status, 200, `authorization status ${authorization.status}`);
  const authorizationResult = await authorization.json() as { url: string };
  const consent = new URL(authorizationResult.url, app.config.origin);
  assert.equal(consent.pathname, '/consent');
  const result = await fetch(`${app.config.issuer}/oauth2/consent`, { method: 'POST', headers: { cookie: app.cookie, origin: app.config.origin, 'content-type': 'application/json' }, body: JSON.stringify({ accept: true, oauth_query: consent.search.slice(1) }) });
  assert.equal(result.status, 200, `consent status ${result.status}`);
  const approved = await result.json() as { url?: string; redirect_uri?: string };
  const callback = new URL(approved.url ?? approved.redirect_uri!);
  const tokenBody = { grant_type: 'authorization_code', client_id: registered.client_id, redirect_uri: redirectUri, code: callback.searchParams.get('code')!, code_verifier: verifier, resource: app.config.resource };
  const response = await fetch(`${app.config.issuer}/oauth2/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(tokenBody) });
  assert.equal(response.status, 200, `token status ${response.status}`);
  const tokens = await response.json() as { access_token: string; refresh_token: string; id_token: string };
  return { ...tokens, clientId: registered.client_id, tokenBody };
}

// One retained revision that reports every byte of the quota but the given ones, so a test reaches the limit without writing 256 MiB.
export async function fillStorage(app: { db: Awaited<ReturnType<typeof openDatabase>>['db']; ownerId: string }, free: number) {
  const artifactId = crypto.randomUUID();
  const revisionId = crypto.randomUUID();
  const createdAt = new Date();
  const snapshot = { metadata: { title: 'Stored bytes', description: '' }, content: { kind: 'text', text: '' }, files: [] } satisfies Snapshot;
  await app.db.transaction(async (connection) => {
    await connection.insert(artifact).values({ id: artifactId, ownerId: app.ownerId, headRevisionId: revisionId, createdAt });
    await connection.insert(artifactRevision).values({ id: revisionId, artifactId, parentRevisionId: null, sequence: 1, authorUserId: app.ownerId, authorClientId: 'storage-fixture', createdAt, sha256: '0'.repeat(64), title: snapshot.metadata.title, description: '', kind: 'text', snapshot: JSON.stringify(snapshot), bytes: storageQuotaBytes - free });
  });
  return artifactId;
}

export function callWhoami(resource: string, token?: string) {
  return fetch(resource, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-11-25', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'whoami', arguments: {} } }) });
}

export function historicalSignIn(app: Awaited<ReturnType<typeof fixture>>, email: string) {
  const auth = createAuth(app.db, { ...app.config, access: { ...app.config.access, ownerEmail: email } });
  return auth.api.signInEmail({ body: { email, password: app.password }, returnHeaders: true });
}

export function designSnapshot(boardCount = 3): Snapshot {
  const paths = Array.from({ length: boardCount }, (_, index) => `boards/Board-${index + 1}.html`);
  const canvas = { v: 1, boards: Object.fromEntries(paths.map((path, index) => [path, { x: index * 1520, y: 0, w: 1440, h: 900, title: `Board ${index + 1}` }])), order: paths };
  return {
    metadata: { title: 'Design canvas', description: `${boardCount} boards` },
    content: { kind: 'design', text: JSON.stringify(canvas) },
    files: paths.map((path) => ({ path, mediaType: 'text/html', encoding: 'utf8', data: `<!doctype html><html lang="es"><meta charset="utf-8"><title>${path}</title><h1>${path}</h1></html>` })),
  };
}

/** Stores a revision as is and makes it the head, bypassing the write path, as a page or look written before a vocabulary or contract change was stored. */
export async function storeHead(app: { db: Awaited<ReturnType<typeof fixture>>['db']; actor: Actor }, artifactId: string, parent: { id: string; sequence: number }, snapshot: Snapshot) {
  const id = randomUUID();
  await app.db.insert(artifactRevision).values({ id, artifactId, parentRevisionId: parent.id, sequence: parent.sequence + 1, authorUserId: app.actor.userId, authorClientId: app.actor.clientId, createdAt: new Date(), sha256: await sha256(canonicalJson(snapshot)), ...revisionMetadata(snapshot), snapshot: canonicalJson(snapshot) });
  await app.db.update(artifact).set({ headRevisionId: id }).where(eq(artifact.id, artifactId));
  return id;
}
