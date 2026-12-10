import assert from 'node:assert/strict';
import { readdir, stat } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { createAuthApp } from '../apps/auth/src/http.ts';
import { fixture } from './helpers.ts';
import { setup, command, request, approve, signIn, storedProfile, interceptTokens, shortInitialToken } from './cli-auth-helpers.ts';

test('CLI native login reuses its public registration, keeps private state, and clears and revokes logout', { timeout: 40_000 }, async (t) => {
  const { app, directory } = await setup(t);
  let registrations = 0;
  const handler = createAuthApp(app.db, app.config);
  app.setAuthHandler(async (incoming) => {
    if (new URL(incoming.url).pathname.endsWith('/oauth2/register')) {
      registrations++;
      const body = await incoming.clone().json() as Record<string, unknown>;
      assert.equal(body.application_type, 'native');
      assert.equal(body.token_endpoint_auth_method, 'none');
      assert.equal('client_secret' in body, false);
      assert.deepEqual(body.grant_types, ['authorization_code', 'refresh_token']);
    }
    return handler(incoming);
  });
  const first = await signIn(t, app, directory);
  assert.equal(first.url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(first.url.searchParams.get('resource'), app.config.resource);
  const whoami = await command(t, app, directory, ['whoami']).result;
  assert.equal(whoami.code, 0, whoami.stderr);
  assert.deepEqual(JSON.parse(whoami.stdout), first.identity);
  assert.equal((await stat(directory)).mode & 0o777, 0o700);
  for (const file of await readdir(directory)) assert.equal((await stat(join(directory, file))).mode & 0o777, 0o600);
  const original = storedProfile(directory, app.config.resource);
  const signedOut = await command(t, app, directory, ['logout']).result;
  assert.equal(signedOut.code, 0, signedOut.stderr);
  assert.deepEqual(JSON.parse(signedOut.stdout), { signedOut: true, remoteRevocation: 'confirmed' });
  const denied = await command(t, app, directory, ['whoami']).result;
  assert.equal(denied.code, 1);
  assert.match(denied.stderr, /You are not signed in\. Run artifacts login --server /);
  const automation = await command(t, app, directory, ['whoami'], { ARTIFACTS_ACCESS_TOKEN: original.tokens.accessToken }).result;
  assert.equal(automation.code, 0, automation.stderr);
  assert.deepEqual(JSON.parse(automation.stdout), first.identity);
  const second = await signIn(t, app, directory);
  assert.equal(second.identity.clientId, first.identity.clientId);
  assert.equal(registrations, 1);
});

test('CLI callback rejects an incorrect path, state, issuer, and duplicate parameters before accepting the real grant', { timeout: 30_000 }, async (t) => {
  const { app, directory } = await setup(t);
  const login = command(t, app, directory, ['login', '--no-browser']);
  const authorization = await login.authorizationUrl();
  const callback = new URL(authorization.searchParams.get('redirect_uri')!);
  callback.search = new URLSearchParams({ code: 'invalid-code', state: authorization.searchParams.get('state')!, iss: app.config.issuer }).toString();
  const wrongPath = new URL(callback); wrongPath.pathname = '/another/callback';
  assert.equal((await request(wrongPath)).status, 404);
  const wrongState = new URL(callback); wrongState.searchParams.set('state', 'incorrect-state');
  assert.equal((await request(wrongState)).status, 400);
  const wrongIssuer = new URL(callback); wrongIssuer.searchParams.set('iss', 'https://other.example/auth');
  assert.equal((await request(wrongIssuer)).status, 400);
  const duplicated = new URL(callback); duplicated.searchParams.append('state', authorization.searchParams.get('state')!);
  assert.equal((await request(duplicated)).status, 400);
  const wrongHostStatus = await new Promise<number | undefined>((resolve, reject) => {
    const outgoing = httpRequest(callback, { headers: { host: 'localhost' }, signal: AbortSignal.timeout(10_000) }, (response) => { response.resume(); resolve(response.statusCode); });
    outgoing.once('error', reject); outgoing.end();
  });
  assert.equal(wrongHostStatus, 404);
  const actualCallback = await approve(app, authorization);
  const result = await login.result;
  assert.equal(result.code, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).userId, app.ownerId);
  await assert.rejects(request(actualCallback), /fetch failed/);
});

test('CLI logout advances the epoch while the browser waits and a late callback cannot restore credentials', { timeout: 30_000 }, async (t) => {
  const { app, directory } = await setup(t);
  const login = command(t, app, directory, ['login', '--no-browser']);
  const authorization = await login.authorizationUrl();
  const before = await command(t, app, directory, ['whoami'], {}, false).result;
  assert.match(before.stderr, /No server is saved/);
  const signedOut = await command(t, app, directory, ['logout']).result;
  assert.equal(signedOut.code, 0, signedOut.stderr);
  assert.deepEqual(JSON.parse(signedOut.stdout), { signedOut: true, remoteRevocation: 'not-needed' });
  await approve(app, authorization);
  const result = await login.result;
  assert.equal(result.code, 1);
  assert.match(result.stderr, /Login was superseded by another login or logout/);
  assert.match((await command(t, app, directory, ['whoami'], {}, false).result).stderr, /No server is saved/);
  const whoami = await command(t, app, directory, ['whoami']).result;
  assert.equal(whoami.code, 1);
  assert.match(whoami.stderr, /You are not signed in/);
});

test('concurrent CLI commands serialize refresh and both use the rotated credentials', { timeout: 35_000 }, async (t) => {
  const { app, directory } = await setup(t);
  let refreshes = 0;
  interceptTokens(app, async (body, response) => {
    if (body.get('grant_type') === 'refresh_token') { refreshes++; await delay(150); }
    return shortInitialToken(body, response);
  });
  const { identity } = await signIn(t, app, directory);
  const results = await Promise.all([command(t, app, directory, ['whoami']).result, command(t, app, directory, ['whoami']).result]);
  for (const result of results) {
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), identity);
  }
  assert.equal(refreshes, 1);
  const signedOut = await command(t, app, directory, ['logout']).result;
  assert.deepEqual(JSON.parse(signedOut.stdout), { signedOut: true, remoteRevocation: 'confirmed' });
});

test('SIGKILL after provider rotation releases the SQLite lock and preserves uncertainty without replaying refresh', { timeout: 35_000 }, async (t) => {
  const { app, directory } = await setup(t);
  let refreshed!: () => void;
  const refreshReceived = new Promise<void>((resolve) => { refreshed = resolve; });
  let refreshes = 0;
  interceptTokens(app, async (body, response) => {
    if (body.get('grant_type') === 'refresh_token') {
      assert.equal(response.status, 200);
      refreshes++;
      refreshed();
      return new Promise<Response>(() => {});
    }
    return shortInitialToken(body, response);
  });
  await signIn(t, app, directory);
  const refreshing = command(t, app, directory, ['whoami']);
  await Promise.race([refreshReceived, delay(10_000, undefined, { ref: false }).then(() => { throw new Error('Refresh was not received'); })]);
  refreshing.child.kill('SIGKILL');
  assert.equal((await refreshing.result).signal, 'SIGKILL');
  const afterCrash = await command(t, app, directory, ['whoami']).result;
  assert.equal(afterCrash.code, 1);
  assert.match(afterCrash.stderr, /The previous token refresh has an uncertain result\. Run artifacts login --server /);
  assert.equal(refreshes, 1);
  const signedOut = await command(t, app, directory, ['logout']).result;
  assert.equal(signedOut.code, 0, signedOut.stderr);
  assert.deepEqual(JSON.parse(signedOut.stdout), { signedOut: true, remoteRevocation: 'unconfirmed' });
});

test('CLI rejects resource metadata mismatches and reports unconfirmed revocation without retaining local tokens', { timeout: 35_000 }, async (t) => {
  const { app, directory } = await setup(t);
  app.setResourceHandler(async (incoming) => new URL(incoming.url).pathname.startsWith('/.well-known/')
    ? Response.json({ resource: `${app.config.resource}/different`, authorization_servers: [app.config.issuer] })
    : app.resourceHandler(incoming));
  const rejected = await command(t, app, directory, ['login', '--no-browser']).result;
  assert.equal(rejected.code, 1);
  assert.match(rejected.stderr, /Protected resource metadata does not match the exact server URL/);
  app.setResourceHandler(app.resourceHandler);
  await signIn(t, app, directory);
  const handler = createAuthApp(app.db, app.config);
  app.setAuthHandler(async (incoming) => new URL(incoming.url).pathname.endsWith('/oauth2/revoke')
    ? new Response(null, { status: 503 }) : handler(incoming));
  const signedOut = await command(t, app, directory, ['logout']).result;
  assert.equal(signedOut.code, 0, signedOut.stderr);
  assert.deepEqual(JSON.parse(signedOut.stdout), { signedOut: true, remoteRevocation: 'unconfirmed' });
  const whoami = await command(t, app, directory, ['whoami']).result;
  assert.equal(whoami.code, 1);
  assert.match(whoami.stderr, /You are not signed in/);
});

test('CLI cancels browser login on SIGTERM and closes its exact loopback listener', { timeout: 25_000 }, async (t) => {
  const { app, directory } = await setup(t);
  const login = command(t, app, directory, ['login', '--no-browser']);
  const authorization = await login.authorizationUrl();
  login.child.kill('SIGTERM');
  const result = await login.result;
  assert.equal(result.code, 1);
  assert.match(result.stderr, /Login cancelled/);
  await assert.rejects(request(authorization.searchParams.get('redirect_uri')!), /fetch failed/);
  const whoami = await command(t, app, directory, ['whoami']).result;
  assert.equal(whoami.code, 1);
  assert.match(whoami.stderr, /You are not signed in/);
});

test('CLI verifies ID token signatures before saving the login', { timeout: 25_000 }, async (t) => {
  const { app, directory } = await setup(t);
  interceptTokens(app, async (body, response) => {
    if (body.get('grant_type') !== 'authorization_code') return response;
    const tokens = await response.json() as { id_token: string };
    const parts = tokens.id_token.split('.');
    parts[2] = (parts[2]!.startsWith('A') ? 'B' : 'A') + parts[2]!.slice(1);
    return Response.json({ ...tokens, id_token: parts.join('.') });
  });
  const login = command(t, app, directory, ['login', '--no-browser']);
  await approve(app, await login.authorizationUrl());
  const result = await login.result;
  assert.equal(result.code, 1);
  assert.match(result.stderr, /oauth GET .*\/jwks.*HTTP 200.*OAuth protocol validation failed/);
  const whoami = await command(t, app, directory, ['whoami']).result;
  assert.equal(whoami.code, 1);
  assert.match(whoami.stderr, /You are not signed in/);
});

test('CLI refuses issuer metadata with foreign, plaintext, or credential-bearing OAuth endpoints', { timeout: 25_000 }, async (t) => {
  const { app, directory } = await setup(t);
  const handler = createAuthApp(app.db, app.config);
  for (const tokenEndpoint of ['https://foreign.example/token', 'http://192.0.2.1/token', 'http://127.1/token', `${app.config.issuer}/oauth2/token?secret=value`]) {
    app.setAuthHandler(async (incoming) => {
      const response = await handler(incoming);
      if (!new URL(incoming.url).pathname.endsWith('/.well-known/openid-configuration')) return response;
      return Response.json({ ...await response.json() as Record<string, unknown>, token_endpoint: tokenEndpoint });
    });
    const rejected = await command(t, app, directory, ['login', '--no-browser']).result;
    assert.equal(rejected.code, 1);
    assert.match(rejected.stderr, /OAuth (endpoints must use the issuer origin|URLs require HTTPS)/);
    assert.ok(rejected.stderr.includes(`oauth GET ${app.config.issuer}/.well-known/openid-configuration HTTP 200`), rejected.stderr);
  }
});

test('CLI allows plain HTTP only on the literal loopback addresses, not on localhost', { timeout: 25_000 }, async (t) => {
  const { app, directory } = await setup(t);
  const named = await command(t, app, directory, ['login', '--no-browser', '--server', app.config.resource.replace('127.0.0.1', 'localhost')], {}, false).result;
  assert.equal(named.code, 1);
  assert.match(named.stderr, /Use http:\/\/127\.0\.0\.1 instead of localhost/);
  app.setResourceHandler(async (incoming) => new URL(incoming.url).pathname.startsWith('/.well-known/')
    ? Response.json({ resource: app.config.resource, authorization_servers: [app.config.issuer.replace('127.0.0.1', 'localhost')] })
    : app.resourceHandler(incoming));
  const issuer = await command(t, app, directory, ['login', '--no-browser']).result;
  assert.equal(issuer.code, 1);
  assert.match(issuer.stderr, /Invalid authorization server URL in protected resource metadata/);
  app.setResourceHandler(async (incoming) => new URL(incoming.url).pathname.startsWith('/.well-known/')
    ? Response.json({ resource: app.config.resource, authorization_servers: [app.config.issuer], artifacts_rest_resource: app.config.resource.replace('127.0.0.1', 'localhost') })
    : app.resourceHandler(incoming));
  const relation = await command(t, app, directory, ['login', '--no-browser']).result;
  assert.equal(relation.code, 1);
  assert.match(relation.stderr, /Invalid artifacts_rest_resource in protected resource metadata/);
});

test('CLI never follows a redirect carrying refresh credentials', { timeout: 30_000 }, async (t) => {
  const { app, directory } = await setup(t);
  interceptTokens(app, shortInitialToken);
  await signIn(t, app, directory);
  let redirectedRequests = 0;
  const handler = createAuthApp(app.db, app.config);
  app.setAuthHandler(async (incoming) => {
    const path = new URL(incoming.url).pathname;
    if (path === '/redirected-token') { redirectedRequests++; return new Response(null, { status: 500 }); }
    if (path.endsWith('/oauth2/token')) return new Response(null, { status: 307, headers: { location: `${app.config.origin}/redirected-token` } });
    return handler(incoming);
  });
  const result = await command(t, app, directory, ['whoami']).result;
  assert.equal(result.code, 1);
  assert.match(result.stderr, /Token refresh failed and its result is uncertain/);
  const retry = await command(t, app, directory, ['whoami']).result;
  assert.equal(retry.code, 1);
  assert.match(retry.stderr, /The previous token refresh has an uncertain result/);
  assert.equal(redirectedRequests, 0);
});

test('CLI logout waits for in-flight refresh and revokes the rotated token before the next command', { timeout: 30_000 }, async (t) => {
  const { app, directory } = await setup(t);
  let received!: () => void;
  let release!: () => void;
  const refreshReceived = new Promise<void>((resolve) => { received = resolve; });
  const releaseRefresh = new Promise<void>((resolve) => { release = resolve; });
  let rotatedToken = '';
  let revokedToken = '';
  const handler = createAuthApp(app.db, app.config);
  app.setAuthHandler(async (incoming) => {
    const path = new URL(incoming.url).pathname;
    const body = incoming.method === 'POST' ? new URLSearchParams(await incoming.clone().text()) : undefined;
    if (path.endsWith('/oauth2/revoke')) revokedToken = body!.get('token')!;
    const response = await handler(incoming);
    if (!path.endsWith('/oauth2/token')) return response;
    if (body!.get('grant_type') === 'refresh_token') {
      const tokens = await response.json() as { refresh_token: string };
      rotatedToken = tokens.refresh_token;
      received();
      await releaseRefresh;
      return Response.json(tokens);
    }
    return shortInitialToken(body!, response);
  });
  const { identity } = await signIn(t, app, directory);
  const refreshing = command(t, app, directory, ['whoami']);
  await Promise.race([refreshReceived, delay(10_000, undefined, { ref: false }).then(() => { throw new Error('Refresh was not received'); })]);
  const loggingOut = command(t, app, directory, ['logout']);
  assert.equal(await Promise.race([loggingOut.result.then(() => 'completed'), delay(250).then(() => 'waiting')]), 'waiting');
  release();
  const current = await refreshing.result;
  assert.equal(current.code, 0, current.stderr);
  assert.deepEqual(JSON.parse(current.stdout), identity);
  const signedOut = await loggingOut.result;
  assert.equal(signedOut.code, 0, signedOut.stderr);
  assert.deepEqual(JSON.parse(signedOut.stdout), { signedOut: true, remoteRevocation: 'confirmed' });
  assert.equal(revokedToken, rotatedToken);
  const next = await command(t, app, directory, ['whoami']).result;
  assert.equal(next.code, 1);
  assert.match(next.stderr, /You are not signed in/);
});

test('CLI isolates DCR registrations and credentials by canonical resource', { timeout: 30_000 }, async (t) => {
  const { app, directory } = await setup(t);
  const other = await fixture({ transport: 'rest', resourcePath: '/other' });
  t.after(() => other.close());
  const first = await signIn(t, app, directory);
  const second = await signIn(t, other, directory);
  assert.notEqual(first.identity.clientId, second.identity.clientId);
  const signedOut = await command(t, app, directory, ['logout']).result;
  assert.deepEqual(JSON.parse(signedOut.stdout), { signedOut: true, remoteRevocation: 'confirmed' });
  const retained = await command(t, other, directory, ['whoami']).result;
  assert.equal(retained.code, 0, retained.stderr);
  assert.deepEqual(JSON.parse(retained.stdout), second.identity);
});

test('a stalled refresh times out, releases coordination, and requires login without a second token request', { timeout: 30_000 }, async (t) => {
  const { app, directory } = await setup(t);
  let refreshes = 0;
  interceptTokens(app, async (body, response) => {
    if (body.get('grant_type') === 'refresh_token') {
      refreshes++;
      return new Promise<Response>(() => {});
    }
    return shortInitialToken(body, response);
  });
  await signIn(t, app, directory);
  const timedOut = await command(t, app, directory, ['whoami']).result;
  assert.equal(timedOut.code, 1);
  assert.match(timedOut.stderr, /Token refresh failed and its result is uncertain/);
  const retry = await command(t, app, directory, ['whoami']).result;
  assert.equal(retry.code, 1);
  assert.match(retry.stderr, /The previous token refresh has an uncertain result/);
  assert.equal(refreshes, 1);
});

test('SIGTERM after the callback aborts token exchange and cannot save a partial login', { timeout: 25_000 }, async (t) => {
  const { app, directory } = await setup(t);
  let received!: () => void;
  const tokenReceived = new Promise<void>((resolve) => { received = resolve; });
  interceptTokens(app, async (body, response) => {
    if (body.get('grant_type') === 'authorization_code') { received(); return new Promise<Response>(() => {}); }
    return response;
  });
  const login = command(t, app, directory, ['login', '--no-browser']);
  const authorization = await login.authorizationUrl();
  await approve(app, authorization);
  await Promise.race([tokenReceived, delay(10_000, undefined, { ref: false }).then(() => { throw new Error('Token request was not received'); })]);
  login.child.kill('SIGTERM');
  const cancelled = await login.result;
  assert.equal(cancelled.code, 1);
  await assert.rejects(request(authorization.searchParams.get('redirect_uri')!), /fetch failed/);
  const whoami = await command(t, app, directory, ['whoami']).result;
  assert.equal(whoami.code, 1);
  assert.match(whoami.stderr, /You are not signed in/);
});

test('a changed resource issuer cannot receive the previous issuer refresh token during login', { timeout: 30_000 }, async (t) => {
  const { app, directory } = await setup(t);
  interceptTokens(app, shortInitialToken);
  await signIn(t, app, directory);
  const other = await fixture({ transport: 'rest' });
  t.after(() => other.close());
  let refreshesAtNewIssuer = 0;
  const otherHandler = createAuthApp(other.db, other.config);
  other.setAuthHandler(async (incoming) => {
    if (new URL(incoming.url).pathname.endsWith('/oauth2/token')) refreshesAtNewIssuer++;
    return otherHandler(incoming);
  });
  app.setResourceHandler(async (incoming) => new URL(incoming.url).pathname.startsWith('/.well-known/')
    ? Response.json({ resource: app.config.resource, authorization_servers: [other.config.issuer] })
    : app.resourceHandler(incoming));
  const login = command(t, app, directory, ['login', '--no-browser']);
  const authorization = await login.authorizationUrl();
  assert.equal(authorization.origin, other.config.origin);
  const whoami = await command(t, app, directory, ['whoami']).result;
  assert.equal(whoami.code, 1);
  assert.match(whoami.stderr, /You are not signed in/);
  assert.equal(refreshesAtNewIssuer, 0);
  login.child.kill('SIGTERM');
  assert.equal((await login.result).code, 1);
});
