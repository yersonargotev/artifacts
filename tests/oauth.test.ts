import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { and, eq, isNotNull } from 'drizzle-orm';
import { oauthClient, oauthClientResource, oauthRefreshToken, session } from '../packages/db/src/schema.ts';
import { decodeJwt } from 'jose';
import { callWhoami, fixture, grant } from './helpers.ts';
import { revokeUserIdentity } from '../apps/auth/src/revocation.ts';
import { createAuth as createAuthCore } from '../apps/auth/src/auth-core.ts';

test('persisted metadata-document clients acquire the new MCP and REST resource links after restart', async () => {
  const app = await fixture({ transport: 'combined', apiResource: true });
  try {
    const clientId = 'https://client.example.test/client.json';
    let metadataReads = 0;
    const transport = {
      isMetadataDocumentUrlAllowed: (value: string) => value === clientId,
      fetchClientMetadataResource: async () => {
        metadataReads++;
        return Response.json({ client_id: clientId, client_name: 'Disposable metadata client', application_type: 'native', redirect_uris: ['http://127.0.0.1:49999/callback'], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }, { headers: { 'cache-control': 'no-store' } });
      },
    };
    const previous = { ...app.config, resource: 'https://previous.example.test/mcp', apiResource: undefined };
    const oldAuth = createAuthCore(app.db, previous, transport);
    app.setAuthHandler((request) => oldAuth.handler(request));
    await grant({ ...app, config: previous }, undefined, clientId);
    const persisted = await app.db.select().from(oauthClient).where(eq(oauthClient.clientId, clientId)).get();
    assert(persisted);
    const links = async () => (await app.db.select().from(oauthClientResource).where(eq(oauthClientResource.clientId, persisted.clientId))).map((link) => link.resourceId).sort();
    assert.deepEqual(await links(), [previous.resource]);
    const oldReads = metadataReads;
    const restarted = createAuthCore(app.db, app.config, transport);
    app.setAuthHandler((request) => restarted.handler(request));
    const token = await grant(app, undefined, clientId);
    assert(metadataReads > oldReads, 'A fresh provider revalidates the persisted client metadata');
    assert.equal((await callWhoami(app.config.resource, token.access_token)).status, 200);
    assert.deepEqual(await links(), [previous.resource, app.config.resource, app.config.apiResource!].sort());
    await grant({ ...app, config: { ...app.config, resource: app.config.apiResource! } }, undefined, clientId);
    assert.deepEqual(await links(), [previous.resource, app.config.resource, app.config.apiResource!].sort());
  } finally { await app.close(); }
});

test('PKCE token and authenticated introspection identify the owner on every MCP request', async () => {
  const app = await fixture();
  try {
    assert.equal((await callWhoami(app.config.resource)).status, 401);
    const token = await grant(app);
    const claims = decodeJwt(token.access_token);
    assert.equal(claims.sub, app.ownerId);
    assert.equal(typeof claims.sid, 'string');
    const response = await callWhoami(app.config.resource, token.access_token);
    assert.equal(response.status, 200);
    const text = await response.text();
    assert.match(text, new RegExp(app.ownerId));
    await revokeUserIdentity(app.db, app.ownerId);
    assert.equal((await callWhoami(app.config.resource, token.access_token)).status, 401);
  } finally { await app.close(); }
});

test('MCP challenges missing credentials, rejects invalid claims and scope, and fails closed on introspection outage', async () => {
  const app = await fixture();
  try {
    const anonymous = await callWhoami(app.config.resource);
    assert.equal(anonymous.status, 401);
    assert.match(anonymous.headers.get('www-authenticate')!, /resource_metadata=/);
    const token = await grant(app);
    const claims = decodeJwt(token.access_token);
    for (const change of [{ sid: undefined }, { aud: 'https://wrong.example/mcp' }, { iss: 'https://wrong.example' }, { exp: Math.floor(Date.now() / 1000) - 60 }, { sid: 'deleted-session' }]) {
      const invalid = await app.auth.api.signJWT({ body: { payload: { ...claims, ...change } } });
      assert.equal((await callWhoami(app.config.resource, invalid.token)).status, 401);
    }
    const parts = token.access_token.split('.');
    parts[2] = (parts[2]!.startsWith('A') ? 'B' : 'A') + parts[2]!.slice(1);
    assert.equal((await callWhoami(app.config.resource, parts.join('.'))).status, 401);
    const anonymousIntrospection = await fetch(`${app.config.issuer}/oauth2/introspect`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: token.access_token }) });
    assert.equal(anonymousIntrospection.status, 401);
    const limited = await grant(app, 'openid profile offline_access');
    const forbidden = await callWhoami(app.config.resource, limited.access_token);
    assert.equal(forbidden.status, 403);
    assert.match(forbidden.headers.get('www-authenticate')!, /insufficient_scope/);
    assert.equal((await callWhoami(app.config.resource, token.access_token)).status, 200);
    let followedRedirect = false;
    app.setAuthHandler(async (request) => {
      if (new URL(request.url).pathname === '/redirected-introspection') followedRedirect = true;
      return new Response(null, { status: 302, headers: { location: `${app.config.origin}/redirected-introspection` } });
    });
    assert.equal((await callWhoami(app.config.resource, token.access_token)).status, 503);
    assert.equal(followedRedirect, false);
    app.setAuthHandler(async () => new Response('unavailable', { status: 503 }));
    assert.equal((await callWhoami(app.config.resource, token.access_token)).status, 503);
    app.setAuthHandler(async () => new Promise<Response>(() => {}));
    assert.equal((await callWhoami(app.config.resource, token.access_token)).status, 503);
  } finally { await app.close(); }
});

test('MCP rejects inactive and inconsistent introspection results without trusting a prior request', async () => {
  const app = await fixture();
  try {
    const token = await grant(app);
    const claims = decodeJwt(token.access_token);
    assert.equal((await callWhoami(app.config.resource, token.access_token)).status, 200);
    app.setAuthHandler(async () => Response.json({ active: false }));
    assert.equal((await callWhoami(app.config.resource, token.access_token)).status, 401);
    app.setAuthHandler(async () => Response.json({ ...claims, active: true, sub: 'other-user' }));
    assert.equal((await callWhoami(app.config.resource, token.access_token)).status, 401);
    app.setAuthHandler(async () => Response.json({ active: true }));
    assert.equal((await callWhoami(app.config.resource, token.access_token)).status, 503);
  } finally { await app.close(); }
});

function refresh(app: Awaited<ReturnType<typeof fixture>>, clientId: string, refreshToken: string) {
  return fetch(`${app.config.issuer}/oauth2/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', client_id: clientId, refresh_token: refreshToken, resource: app.config.resource }) });
}

test('refresh rotation replays the same response during grace and rejects reuse after its persisted deadline', async () => {
  const app = await fixture();
  try {
    const original = await grant(app);
    const renewed = await refresh(app, original.clientId, original.refresh_token);
    assert.equal(renewed.status, 200);
    const tokens = await renewed.json() as { access_token: string; refresh_token: string; expires_in: number; expires_at: number };
    assert.notEqual(tokens.refresh_token, original.refresh_token);
    const replayRequestedAt = Math.floor(Date.now() / 1000);
    const replay = await refresh(app, original.clientId, original.refresh_token);
    assert.equal(replay.status, 200);
    const replayed = await replay.json() as typeof tokens;
    const { expires_in: originalExpiresIn, ...credentials } = tokens;
    const { expires_in: replayExpiresIn, ...replayedCredentials } = replayed;
    assert.deepEqual(replayedCredentials, credentials);
    assert.equal(replayed.expires_at, tokens.expires_at);
    assert(replayExpiresIn > 0 && replayExpiresIn <= originalExpiresIn);
    assert(replayExpiresIn <= Math.max(0, tokens.expires_at - replayRequestedAt));
    assert(replayExpiresIn >= Math.max(0, tokens.expires_at - Math.floor(Date.now() / 1000)));
    await app.db.update(oauthRefreshToken).set({ rotationReplayExpiresAt: new Date(Date.now() - 1000) }).where(and(eq(oauthRefreshToken.clientId, original.clientId), isNotNull(oauthRefreshToken.rotatedAt)));
    assert.equal((await refresh(app, original.clientId, original.refresh_token)).status, 400);
    assert.equal((await refresh(app, original.clientId, tokens.refresh_token)).status, 400);
  } finally { await app.close(); }
});

test('a surviving refresh after central deletion mints no usable MCP identity', async () => {
  const app = await fixture();
  try {
    const original = await grant(app);
    const claims = decodeJwt(original.access_token);
    const central = await app.db.select().from(session).where(eq(session.id, String(claims.sid))).get();
    assert.equal(central?.userId, claims.sub);
    await app.db.delete(session).where(eq(session.userId, app.ownerId));
    assert.equal((await callWhoami(app.config.resource, original.access_token)).status, 401);
    const response = await refresh(app, original.clientId, original.refresh_token);
    assert.equal(response.status, 200);
    const tokens = await response.json() as { access_token: string };
    assert.equal(decodeJwt(tokens.access_token).sid, null);
    assert.equal((await callWhoami(app.config.resource, tokens.access_token)).status, 401);
  } finally { await app.close(); }
});

test('concurrent refresh and family invalidation cannot bypass a deleted central session', async () => {
  const app = await fixture();
  try {
    const original = await grant(app);
    const first = await refresh(app, original.clientId, original.refresh_token);
    assert.equal(first.status, 200);
    const rotated = await first.json() as { access_token: string; refresh_token: string };
    await app.db.update(oauthRefreshToken).set({ rotationReplayExpiresAt: new Date(Date.now() - 1000) }).where(and(eq(oauthRefreshToken.clientId, original.clientId), isNotNull(oauthRefreshToken.rotatedAt)));
    const [reused, concurrent] = await Promise.all([refresh(app, original.clientId, original.refresh_token), refresh(app, original.clientId, rotated.refresh_token)]);
    assert.equal(reused.status, 400);
    assert([200, 400].includes(concurrent.status));
    await app.db.delete(session).where(eq(session.userId, app.ownerId));
    for (const token of [original.access_token, rotated.access_token]) assert.equal((await callWhoami(app.config.resource, token)).status, 401);
    if (concurrent.status === 200) {
      const token = await concurrent.json() as { access_token: string };
      assert.equal((await callWhoami(app.config.resource, token.access_token)).status, 401);
    }
  } finally { await app.close(); }
});

test('authorization codes are single-use, signup is closed, and global revocation rejects cross-origin mutations', async () => {
  const app = await fixture();
  try {
    const original = await grant(app);
    const replay = await fetch(`${app.config.issuer}/oauth2/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(original.tokenBody) });
    assert.equal(replay.status, 400);
    const signup = await fetch(`${app.config.issuer}/sign-up/email`, { method: 'POST', headers: { origin: app.config.origin, 'content-type': 'application/json' }, body: JSON.stringify({ email: 'other@example.test', password: 'a-strong-test-password', name: 'Other' }) });
    assert.equal(signup.status, 400);
    const denied = await fetch(`${app.config.origin}/revoke-all`, { method: 'POST', headers: { cookie: app.cookie, origin: 'https://attacker.example' }, redirect: 'manual' });
    assert.equal(denied.status, 403);
    const revoked = await fetch(`${app.config.origin}/revoke-all`, { method: 'POST', headers: { cookie: app.cookie, origin: app.config.origin }, redirect: 'manual' });
    assert.equal(revoked.status, 303);
    assert.match(revoked.headers.get('set-cookie')!, /Max-Age=0/);
    assert.equal((await callWhoami(app.config.resource, original.access_token)).status, 401);
  } finally { await app.close(); }
});

test('dynamic registration accepts only loopback and app-scheme redirects, and consent names the destination', async () => {
  const app = await fixture();
  try {
    // Registration is rate limited per address, so each attempt starts a fresh window.
    const register = async (body: Record<string, unknown>) => {
      await app.client.execute("DELETE FROM verification WHERE id LIKE 'artifacts:auth-rate:%'");
      return fetch(`${app.config.issuer}/oauth2/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'Claude Code', token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], ...body }) });
    };
    for (const body of [
      { redirect_uris: ['https://attacker.example/callback'] },
      { application_type: 'native', redirect_uris: ['https://attacker.example/callback'] },
      { application_type: 'web', redirect_uris: ['https://attacker.example/callback'] },
      { redirect_uris: ['http://127.0.0.1:49999/callback', 'https://attacker.example/callback'] },
      { redirect_uris: ['http://attacker.example/callback'] },
      { redirect_uris: ['http://user@127.0.0.1/callback'] },
      { application_type: 'native', redirect_uris: ['com.attacker.app:/callback'] },
      { redirect_uris: [] },
      {},
    ]) {
      const response = await register(body);
      assert.equal(response.status, 400, JSON.stringify(body));
      assert.equal((await response.json() as { error?: string }).error, 'invalid_redirect_uri');
    }
    const loopback = await register({ redirect_uris: ['http://localhost:49999/callback'] });
    assert.equal(loopback.status, 201);
    const mobile = await register({ application_type: 'native', redirect_uris: ['com.sparkydevs.artifacts:/oauth/callback'] });
    assert.equal(mobile.status, 201);
    const { client_id } = await mobile.json() as { client_id: string };

    const consent = (params: Record<string, string>) => fetch(`${app.config.origin}/consent?${new URLSearchParams(params)}`, { headers: { cookie: app.cookie } }).then((response) => response.text());
    const unverified = await consent({ client_id, redirect_uri: 'com.sparkydevs.artifacts:/oauth/callback' });
    assert.match(unverified, /Cliente no verificado/);
    assert.match(unverified, /la app Artifacts en este dispositivo/);
    assert.match(await consent({ client_id, redirect_uri: 'http://127.0.0.1:49999/callback' }), /127\.0\.0\.1:49999, una aplicación en este equipo/);
    const remote = await consent({ client_id, redirect_uri: 'https://attacker.example/cb?<script>' });
    assert.match(remote, /<strong>attacker\.example<\/strong>/);
    const verified = await consent({ client_id: 'https://claude.ai/oauth/claude-code-client-metadata', redirect_uri: 'http://localhost:5555/callback' });
    assert.match(verified, /Cliente verificado de claude\.ai/);
  } finally { await app.close(); }
});

test('auth pages forbid framing, run only their own script and style, and every auth response asks for HTTPS', async () => {
  for (const emailCode of [false, true]) {
    const app = await fixture({ emailCode, dashboard: 'https://panel.example.test' });
    try {
      const pages = ['/', '/sign-in', '/consent?client_id=unknown&redirect_uri=http://127.0.0.1:49999/callback', '/revoke-all'];
      for (const path of pages) {
        const response = await fetch(`${app.config.origin}${path}`, { headers: { cookie: app.cookie } });
        assert.equal(response.status, 200, path);
        const html = await response.text();
        const hash = (tag: string) => `'sha256-${createHash('sha256').update(html.match(new RegExp(`<${tag}>([\\s\\S]*)</${tag}>`))![1]!).digest('base64')}'`;
        const directives = new Map(response.headers.get('content-security-policy')!.split(';').map((directive) => { const [name, ...values] = directive.trim().split(/\s+/); return [name!, values.join(' ')]; }));
        assert.deepEqual(Object.fromEntries(directives), {
          'default-src': "'self'",
          'script-src': hash('script'),
          'style-src': hash('style'),
          'object-src': "'none'",
          'base-uri': "'none'",
          'form-action': "'self' https://panel.example.test",
          'frame-ancestors': "'none'",
        }, path);
        assert.equal(response.headers.get('x-frame-options'), 'DENY', path);
        assert.equal(response.headers.get('strict-transport-security'), 'max-age=31536000; includeSubDomains', path);
      }
      for (const response of [
        await fetch(`${app.config.origin}/health`),
        await fetch(`${app.config.issuer}/error?error=invalid_request`),
        await fetch(`${app.config.origin}/revoke-all`, { redirect: 'manual' }),
      ]) {
        assert.equal(response.headers.get('strict-transport-security'), 'max-age=31536000; includeSubDomains', response.url);
        assert.match(response.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/, response.url);
        assert.equal(response.headers.get('x-frame-options'), 'DENY', response.url);
      }
    } finally { await app.close(); }
  }
});
