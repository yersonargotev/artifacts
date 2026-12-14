import { artifact, artifactShare, user } from '../packages/db/src/schema.ts';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { unzipSync } from 'fflate';
import { fillStorage, fixture, grant } from './helpers.ts';
import { storageQuotaBytes } from '../packages/artifacts/src/limits.ts';
import { canonicalResource, protectedResourceMetadataUrl, restBase } from '../packages/contracts/src/http.ts';
import { createArtifactStore } from '../packages/artifacts/src/index.ts';
import { createPanel } from '../packages/artifacts/src/panel/index.ts';
import { snapshotBytes, type Actor, type ArtifactRead, type Share, type Snapshot } from '../packages/contracts/src/index.ts';
import { createArtifactRestApp } from '../packages/rest/src/index.ts';
import { createArtifactHttpClient } from '../packages/client/src/index.ts';

const snapshot: Snapshot = { metadata: { title: 'HTTP retained artifact', description: 'A complete REST snapshot', custom: { preserved: ['one', 2] } }, content: { kind: 'html', text: '<h1>REST first revision</h1>' }, files: [{ path: 'data/raw.bin', mediaType: 'application/octet-stream', encoding: 'base64', data: 'AAEC/w==' }] };
const fullScope = 'openid profile offline_access artifacts:read artifacts:write artifacts:publish';

test('separate REST and MCP URLs discover exact audiences and share retained artifacts', async () => {
  const app = await fixture({ transport: 'combined', apiResource: true });
  try {
    const resource = app.config.apiResource!;
    const restApp = { ...app, config: { ...app.config, resource } };
    const restGrant = await grant(restApp, fullScope);
    const restToken = restGrant.access_token;
    const mcpToken = (await grant(app, fullScope, restGrant.clientId)).access_token;
    const call = api(restApp, restToken);
    assert.equal(new URL(restBase(resource)).pathname, '/v1');
    for (const audience of [resource, app.config.resource]) {
      const metadata = await fetch(protectedResourceMetadataUrl(audience));
      assert.equal(metadata.status, 200);
      const discovery = await metadata.json() as { resource: string; artifacts_rest_resource?: string };
      assert.equal(discovery.resource, audience);
      assert.equal(discovery.artifacts_rest_resource, audience === app.config.resource ? resource : undefined);
    }
    const challenge = await fetch(app.config.resource);
    assert.equal(challenge.status, 401);
    assert(challenge.headers.get('www-authenticate')?.includes(`resource_metadata="${protectedResourceMetadataUrl(app.config.resource)}"`));
    assert.equal((await (await call('/identity')).json()).userId, app.ownerId);
    const created = await (await call('/artifacts', 'POST', { requestId: 'separate-routes-create', snapshot })).json() as ArtifactRead;
    assert.deepEqual((await mcp(app, mcpToken, 'artifacts_read', { artifactId: created.artifactId })).structuredContent, created);
    await error(await fetch(`${resource}/v1/artifacts`, { headers: { authorization: `Bearer ${mcpToken}` } }), 401, 'unauthenticated');
    assert.equal((await fetch(app.config.resource, { headers: { authorization: `Bearer ${restToken}` } })).status, 401);
    await error(await fetch(`${resource}/v1/artifacts`), 401, 'unauthenticated');
    assert.equal((await fetch(`${app.config.resource}/v1/artifacts`)).status, 404);
    const refreshed = await fetch(`${app.config.issuer}/oauth2/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', client_id: restGrant.clientId, refresh_token: restGrant.refresh_token, resource }) });
    assert.equal(refreshed.status, 200);
    const renewed = await refreshed.json() as { access_token: string };
    assert.equal((await api(restApp, renewed.access_token)('/identity')).status, 200);
    assert.equal((await fetch(app.config.resource, { headers: { authorization: `Bearer ${renewed.access_token}` } })).status, 401);
  } finally { await app.close(); }
});

test('REST-only handler uses the origin audience without constructing MCP', async () => {
  const app = await fixture({ transport: 'rest', apiResource: true });
  try {
    const resource = app.config.apiResource!;
    const restApp = { ...app, config: { ...app.config, resource } };
    const token = (await grant(restApp, fullScope)).access_token;
    assert.equal((await (await api(restApp, token)('/identity')).json()).userId, app.ownerId);
    assert.equal((await fetch(app.config.resource)).status, 404);
  } finally { await app.close(); }
});
function api(app: Awaited<ReturnType<typeof fixture>>, token: string) {
  return (path: string, method = 'GET', body?: unknown) => fetch(`${restBase(app.config.resource)}${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), redirect: 'manual' });
}
async function error(response: Response, status: number, code: string) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const value = await response.json() as { error: { code: string; message: string; details: Record<string, unknown> } };
  assert.equal(value.error.code, code);
  assert.equal(typeof value.error.message, 'string');
  return value.error;
}
async function mcp(app: Awaited<ReturnType<typeof fixture>>, token: string, name: string, args: unknown) {
  const response = await fetch(app.config.resource, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-11-25' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
  assert.equal(response.status, 200);
  const text = await response.text();
  const value = JSON.parse(text.startsWith('event:') ? text.split('\n').find((line) => line.startsWith('data: '))!.slice(6) : text) as { result: { structuredContent: unknown; isError?: boolean } };
  return value.result;
}

test('REST sharing normalizes, lists, replays across transports, and never restores a revoked share', async () => {
  const app = await fixture({ allowGuests: true, transport: 'combined' });
  try {
    const tokens = await grant(app, fullScope);
    const call = api(app, tokens.access_token);
    const created = await (await call('/artifacts', 'POST', { requestId: 'sharing-rest-create', snapshot })).json() as ArtifactRead;
    const path = `/artifacts/${created.artifactId}/shares`;
    const command = { requestId: 'sharing-rest-normalize', email: ' Ana@Example.com ' };
    const response = await call(path, 'POST', command);
    assert.equal(response.status, 201);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const share = await response.json() as Share;
    assert.deepEqual(share, { shareId: share.shareId, artifactId: created.artifactId, kind: 'email', value: 'ana@example.com', createdAt: share.createdAt });
    assert.equal(typeof share.shareId, 'string');
    assert.equal(Number.isNaN(Date.parse(share.createdAt)), false);
    assert.deepEqual(await (await call(path, 'POST', { ...command, email: 'ana@example.com' })).json(), share);
    assert.deepEqual(await (await call(path, 'POST', { requestId: 'sharing-rest-duplicate', email: 'ANA@example.com' })).json(), share);
    assert.deepEqual((await mcp(app, tokens.access_token, 'artifacts_share', { ...command, artifactId: created.artifactId })).structuredContent, share);
    const listing = await call(path);
    assert.equal(listing.status, 200);
    assert.equal(listing.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await listing.json(), { items: [share] });
    await error(await call(path, 'POST', { ...command, email: 'other@example.com' }), 409, 'request_conflict');
    const remove = { requestId: 'sharing-rest-remove' };
    for (let retry = 0; retry < 2; retry++) {
      const removed = await call(`${path}/${share.shareId}`, 'DELETE', remove);
      assert.equal(removed.status, 204);
      assert.equal(removed.headers.get('cache-control'), 'no-store');
      assert.equal(removed.headers.has('content-type'), false);
      assert.equal((await removed.arrayBuffer()).byteLength, 0);
    }
    assert.deepEqual((await mcp(app, tokens.access_token, 'artifacts_unshare', { ...remove, artifactId: created.artifactId, shareId: share.shareId })).structuredContent, { artifactId: created.artifactId, shareId: share.shareId });
    await error(await call(`${path}/${share.shareId}`, 'DELETE', { requestId: 'sharing-rest-missing' }), 404, 'not_found');
    await error(await call(`${path}/different`, 'DELETE', remove), 409, 'request_conflict');
    assert.deepEqual(await (await call(path, 'POST', command)).json(), share);
    assert.deepEqual(await (await call(path)).json(), { items: [] });
  } finally { await app.close(); }
});

test('REST sharing validates strict path-owned commands, queries, methods, media types, and Origin', async () => {
  const app = await fixture({ allowGuests: true, transport: 'rest' });
  try {
    const call = api(app, (await grant(app, fullScope)).access_token);
    const created = await (await call('/artifacts', 'POST', { requestId: 'sharing-boundaries-create', snapshot })).json() as ArtifactRead;
    const path = `/artifacts/${created.artifactId}/shares`;
    const command = { requestId: 'sharing-boundaries-share', email: 'ana@example.com' };
    const wrongMethod = await call(path, 'PUT', command);
    await error(wrongMethod, 405, 'method_not_allowed');
    assert.equal(wrongMethod.headers.get('allow'), 'GET, POST');
    const wrongItemMethod = await call(`${path}/share`);
    await error(wrongItemMethod, 405, 'method_not_allowed');
    assert.equal(wrongItemMethod.headers.get('allow'), 'DELETE');
    for (const suffix of ['/', '/share/extra']) await error(await call(`${path}${suffix}`), 404, 'not_found');
    for (const [method, suffix, body] of [['GET', '', undefined], ['POST', '', command], ['DELETE', '/share', { requestId: 'sharing-boundaries-delete' }]] as const) {
      await error(await call(`${path}${suffix}?unknown=1`, method, body), 400, 'invalid_input');
    }
    for (const body of [{ ...command, artifactId: created.artifactId }, { ...command, shareId: 'share' }, { ...command, email: 'not-an-email' }, { email: 'ana@example.com' }]) await error(await call(path, 'POST', body), 400, 'invalid_input');
    for (const body of [{}, { requestId: 'short' }, { requestId: 'sharing-boundaries-delete', artifactId: created.artifactId }, { requestId: 'sharing-boundaries-delete', shareId: 'share' }]) await error(await call(`${path}/share`, 'DELETE', body), 400, 'invalid_input');
    const token = (await grant(app, fullScope)).access_token;
    for (const [method, suffix] of [['POST', ''], ['DELETE', '/share']] as const) {
      const url = `${restBase(app.config.resource)}${path}${suffix}`;
      await error(await fetch(url, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'text/plain' }, body: '{}' }), 415, 'unsupported_media_type');
      await error(await fetch(url, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: '{' }), 400, 'invalid_input');
      await error(await fetch(url, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', origin: 'https://foreign.example' }, body: JSON.stringify(command) }), 403, 'forbidden');
    }
    await error(await call(`${path}/share`, 'DELETE'), 415, 'unsupported_media_type');
    assert.deepEqual(await (await call(path)).json(), { items: [] });
  } finally { await app.close(); }
});

test('REST sharing enforces publish-only authority, ownership, artifact binding, and revocation before replay', async () => {
  const app = await fixture({ allowGuests: true, transport: 'rest' });
  try {
    const owner = api(app, (await grant(app, fullScope)).access_token);
    const first = await (await owner('/artifacts', 'POST', { requestId: 'sharing-authority-first', snapshot })).json() as ArtifactRead;
    const second = await (await owner('/artifacts', 'POST', { requestId: 'sharing-authority-second', snapshot })).json() as ArtifactRead;
    const path = `/artifacts/${first.artifactId}/shares`;
    const command = { requestId: 'sharing-authority-command', email: 'ana@example.com' };
    const publisherToken = (await grant(app, 'openid profile offline_access artifacts:publish')).access_token;
    const publisher = api(app, publisherToken);
    const shared = await publisher(path, 'POST', command);
    assert.equal(shared.status, 201);
    const share = await shared.json() as Share;
    assert.deepEqual(await (await publisher(path)).json(), { items: [share] });
    for (const scope of ['artifacts:read', 'artifacts:write']) {
      const limited = api(app, (await grant(app, `openid profile offline_access ${scope}`)).access_token);
      for (const [suffix, method, body] of [['', 'GET', undefined], ['', 'POST', command], [`/${share.shareId}`, 'DELETE', { requestId: 'sharing-authority-remove' }]] as const) {
        const response = await limited(`${path}${suffix}`, method, body);
        const result = await error(response, 403, 'forbidden');
        assert.deepEqual(result.details, { requiredScopes: ['artifacts:publish'] });
        assert.match(response.headers.get('www-authenticate')!, /insufficient_scope/);
      }
    }
    await error(await publisher(`/artifacts/${second.artifactId}/shares/${share.shareId}`, 'DELETE', { requestId: 'sharing-authority-wrong-artifact' }), 404, 'not_found');
    assert.deepEqual(await (await publisher(path)).json(), { items: [share] });
    await app.auth.api.signUpEmail({ body: { name: 'Guest', email: 'sharing-guest@example.test', password: app.password } });
    await app.db.insert(artifactShare).values({ id: randomUUID(), artifactId: (await app.db.select({ id: artifact.id }).from(artifact).where(eq(artifact.ownerId, app.ownerId)).limit(1))[0]!.id, kind: 'email', value: 'sharing-guest@example.test', createdBy: app.ownerId, createdAt: new Date() }).onConflictDoNothing();
    const signIn = await app.auth.api.signInEmail({ body: { email: 'sharing-guest@example.test', password: app.password }, returnHeaders: true });
    const cookie = signIn.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ');
    const guest = api(app, (await grant({ ...app, cookie }, fullScope)).access_token);
    for (const [suffix, method, body] of [['', 'GET', undefined], ['', 'POST', command], [`/${share.shareId}`, 'DELETE', { requestId: 'sharing-guest-remove' }]] as const) assert.deepEqual((await error(await guest(`${path}${suffix}`, method, body), 403, 'forbidden')).details, { requiredScopes: ['artifacts:publish'] });
    const remove = { requestId: 'sharing-authority-remove' };
    assert.equal((await publisher(`${path}/${share.shareId}`, 'DELETE', remove)).status, 204);
    const revoked = await fetch(`${app.config.origin}/revoke-all`, { method: 'POST', headers: { cookie: app.cookie, origin: app.config.origin }, redirect: 'manual' });
    assert.equal(revoked.status, 303);
    await error(await publisher(path, 'POST', command), 401, 'unauthenticated');
    await error(await publisher(`${path}/${share.shareId}`, 'DELETE', remove), 401, 'unauthenticated');
    await error(await publisher(path), 401, 'unauthenticated');
  } finally { await app.close(); }
});

test('REST sharing recovers lost committed POST and DELETE responses with the same commands', async () => {
  const app = await fixture({ allowGuests: true, transport: 'rest' });
  try {
    const call = api(app, (await grant(app, fullScope)).access_token);
    const created = await (await call('/artifacts', 'POST', { requestId: 'sharing-lost-create', snapshot })).json() as ArtifactRead;
    const path = `/artifacts/${created.artifactId}/shares`;
    const command = { requestId: 'sharing-lost-post', email: 'ana@example.com' };
    app.dropNextResourceResponse('POST');
    await assert.rejects(call(path, 'POST', command), /fetch failed/);
    const retried = await call(path, 'POST', command);
    assert.equal(retried.status, 201);
    const share = await retried.json() as Share;
    assert.deepEqual(await (await call(path)).json(), { items: [share] });
    const remove = { requestId: 'sharing-lost-delete' };
    app.dropNextResourceResponse('DELETE');
    await assert.rejects(call(`${path}/${share.shareId}`, 'DELETE', remove), /fetch failed/);
    const removed = await call(`${path}/${share.shareId}`, 'DELETE', remove);
    assert.equal(removed.status, 204);
    assert.equal(await removed.text(), '');
    assert.deepEqual(await (await call(path)).json(), { items: [] });
  } finally { await app.close(); }
});

test('REST lists published artifacts shared with the caller without the owner project or slug', async () => {
  const app = await fixture({ allowGuests: true, transport: 'rest' });
  try {
    const owner = api(app, (await grant(app, fullScope)).access_token);
    const create = async (requestId: string, call = owner) => await (await call('/artifacts', 'POST', { requestId, snapshot, project: 'Private project', slug: requestId })).json() as ArtifactRead;
    const publish = async (read: ArtifactRead, call = owner) => await (await call(`/artifacts/${read.artifactId}/publication`, 'PUT', { requestId: `${read.artifactId}-publish`, artifactId: read.artifactId, revisionId: read.revision.id, expectedPublicationVersion: 0 })).json() as { url: string };
    const share = async (read: ArtifactRead, call = owner) => assert.equal((await call(`/artifacts/${read.artifactId}/shares`, 'POST', { requestId: `${read.artifactId}-share`, email: 'shared-guest@example.test' })).status, 201);
    const published = await create('shared-list-published');
    const publication = await publish(published);
    await share(published);
    await share(await create('shared-list-unpublished'));
    await publish(await create('shared-list-not-shared'));
    const signedUp = await app.auth.api.signUpEmail({ body: { name: 'Guest', email: 'shared-guest@example.test', password: app.password } });
    await app.db.update(user).set({ emailVerified: true }).where(eq(user.id, signedUp.user.id));
    const signIn = await app.auth.api.signInEmail({ body: { email: 'shared-guest@example.test', password: app.password }, returnHeaders: true });
    const cookie = signIn.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ');
    const guestToken = (await grant({ ...app, cookie }, fullScope)).access_token;
    const guest = api(app, guestToken);
    await error(await guest('/artifacts', 'POST', { requestId: 'shared-list-guest-own', snapshot }), 403, 'forbidden');

    const response = await guest('/shared');
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const expected = { items: [{ artifactId: published.artifactId, title: snapshot.metadata.title, ownerName: 'Test owner', url: publication.url }] };
    assert.deepEqual(await response.json(), expected, 'only the published artifact another owner shared, without project or slug');
    assert.deepEqual(await createArtifactHttpClient({ resource: app.config.resource, accessToken: guestToken }).listSharedWithMe(), expected, 'the typed client parses the same list');
    assert.deepEqual(await (await owner('/shared')).json(), { items: [] }, 'a caller with no shares gets an empty list');

    const missing = await fetch(`${restBase(app.config.resource)}/shared`);
    await error(missing, 401, 'unauthenticated');
    assert.match(missing.headers.get('www-authenticate')!, /invalid_token/);
    const limited = await api(app, (await grant(app, 'openid profile offline_access artifacts:write artifacts:publish')).access_token)('/shared');
    assert.deepEqual((await error(limited, 403, 'forbidden')).details, { requiredScopes: ['artifacts:read'] });
    assert.match(limited.headers.get('www-authenticate')!, /insufficient_scope/);
    const wrongMethod = await guest('/shared', 'POST', {});
    await error(wrongMethod, 405, 'method_not_allowed');
    assert.equal(wrongMethod.headers.get('allow'), 'GET');
    await error(await guest('/shared?limit=1'), 400, 'invalid_input');
    await error(await guest('/shared/extra'), 404, 'not_found');
  } finally { await app.close(); }
});

test('REST issues a preview grant: the owner any revision, a shared user only the published one', async () => {
  const app = await fixture({ allowGuests: true, transport: 'rest' });
  try {
    const ownerToken = (await grant(app, fullScope)).access_token;
    const owner = api(app, ownerToken);
    const created = await (await owner('/artifacts', 'POST', { requestId: 'preview-create', snapshot })).json() as ArtifactRead;
    const head = await (await owner(`/artifacts/${created.artifactId}`, 'PUT', { requestId: 'preview-update', artifactId: created.artifactId, expectedRevisionId: created.revision.id, snapshot: { ...snapshot, content: { kind: 'html', text: '<h1>Unpublished head</h1>' } } })).json() as ArtifactRead;
    const path = `/artifacts/${created.artifactId}/preview`;
    const response = await owner(path, 'POST', {});
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const issued = await response.json() as { url: string; revisionId: string; expiresAt: string };
    assert.deepEqual(Object.keys(issued), ['url', 'revisionId', 'expiresAt']);
    assert.equal(issued.revisionId, head.revision.id, 'the owner gets the unpublished head by default');
    const url = new URL(issued.url);
    assert.equal(url.pathname, '/preview');
    assert.deepEqual({ artifactId: url.searchParams.get('artifactId'), revisionId: url.searchParams.get('revisionId') }, { artifactId: created.artifactId, revisionId: head.revision.id });
    assert.equal((await (await owner(path, 'POST', { revisionId: created.revision.id })).json() as { revisionId: string }).revisionId, created.revision.id, 'the owner may name an older revision');
    const typed = await createArtifactHttpClient({ resource: app.config.resource, accessToken: ownerToken }).preview({ artifactId: created.artifactId, revisionId: created.revision.id });
    assert.equal(typed.revisionId, created.revision.id, 'the typed client parses the grant');
    await error(await owner(path, 'POST', { revisionId: 'missing' }), 404, 'not_found');
    await error(await owner(path, 'POST', { artifactId: created.artifactId }), 400, 'invalid_input');
    await error(await owner(path, 'POST'), 415, 'unsupported_media_type');
    const get = await owner(path);
    await error(get, 405, 'method_not_allowed');
    assert.equal(get.headers.get('allow'), 'POST');
    const limited = await api(app, (await grant(app, 'openid profile offline_access artifacts:write artifacts:publish')).access_token)(path, 'POST', {});
    assert.deepEqual((await error(limited, 403, 'forbidden')).details, { requiredScopes: ['artifacts:read'] });

    assert.equal((await owner(`/artifacts/${created.artifactId}/shares`, 'POST', { requestId: 'preview-share', email: 'preview-guest@example.test' })).status, 201);
    const signedUp = await app.auth.api.signUpEmail({ body: { name: 'Guest', email: 'preview-guest@example.test', password: app.password } });
    await app.db.update(user).set({ emailVerified: true }).where(eq(user.id, signedUp.user.id));
    const signIn = await app.auth.api.signInEmail({ body: { email: 'preview-guest@example.test', password: app.password }, returnHeaders: true });
    const guest = api(app, (await grant({ ...app, cookie: signIn.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ') }, fullScope)).access_token);
    await error(await guest(path, 'POST', {}), 404, 'not_found');
    await owner(`/artifacts/${created.artifactId}/publication`, 'PUT', { requestId: 'preview-publish', artifactId: created.artifactId, revisionId: created.revision.id, expectedPublicationVersion: 0 });
    assert.equal((await (await guest(path, 'POST', {})).json() as { revisionId: string }).revisionId, created.revision.id, 'a shared user gets the published revision');
    await error(await guest(path, 'POST', { revisionId: head.revision.id }), 404, 'not_found');
  } finally { await app.close(); }
});

test('REST serves the panel reading list with its counts and projects to a read token', async () => {
  const app = await fixture({ transport: 'rest' });
  try {
    const token = (await grant(app, fullScope)).access_token;
    const owner = api(app, token);
    const page = (title: string): Snapshot => ({ metadata: { title, description: `About ${title}` }, content: { kind: 'markdown', text: title }, files: [] });
    const alpha = await (await owner('/batch', 'POST', { requestId: 'library-alpha', operations: Array.from({ length: 25 }, (_, index) => ({ op: 'create', project: 'Alpha', snapshot: page(`Alpha report ${index}`) })) })).json() as { results: { artifactId: string; revisionId: string }[] };
    const create = async (title: string, project?: string) => await (await owner('/artifacts', 'POST', { requestId: `library-${title}`, snapshot: page(title), ...(project ? { project } : {}) })).json() as ArtifactRead;
    const publish = async (artifactId: string, revisionId: string) => assert.equal((await owner(`/artifacts/${artifactId}/publication`, 'PUT', { requestId: `library-publish-${artifactId}`, artifactId, revisionId, expectedPublicationVersion: 0 })).status, 200);
    await create('Alpha report latest', 'Alpha');
    const beta = await create('Beta note', 'Beta');
    await create('Beta sketch', 'Beta');
    const loose = await create('Loose page');
    await create('Loose draft');
    await publish(alpha.results[3]!.artifactId, alpha.results[3]!.revisionId);
    await publish(beta.artifactId, beta.revision.id);
    await publish(loose.artifactId, loose.revision.id);
    await owner(`/artifacts/${loose.artifactId}`, 'PUT', { requestId: 'library-loose-edit', artifactId: loose.artifactId, expectedRevisionId: loose.revision.id, snapshot: page('Loose page edited') });

    const actor = await (await owner('/identity')).json() as Actor;
    const panel = createPanel(app.db, { access: app.config.access, publishOrigin: 'https://published.example.test' });
    const client = createArtifactHttpClient({ resource: app.config.resource, accessToken: token });
    const read = async (query: Record<string, string | boolean>, panelQuery: Parameters<typeof panel.library>[1]) => {
      const path = `/library?${new URLSearchParams(Object.entries(query).map(([key, value]) => [key, String(value)]))}`;
      const response = await owner(path);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      const body = await response.json();
      const { workspace, page: shown } = await panel.library(actor, panelQuery);
      const expected = JSON.parse(JSON.stringify({ items: shown.cards, nextCursor: shown.next, counts: shown.counts, total: workspace.total, unfiled: workspace.unfiled, projects: workspace.projects }));
      assert.deepEqual(body, expected, `GET ${path} matches the panel`);
      assert.deepEqual(await client.library(query), expected, 'the typed client parses the same page');
      return body as { items: { artifactId: string; title: string }[]; nextCursor: string | null; counts: Record<string, number> };
    };
    const everything = await read({}, {});
    assert.deepEqual(everything.counts, { all: 30, published: 2, unpublished: 27, pending: 1 });
    assert.equal(everything.items[0]!.artifactId, loose.artifactId, 'the newest head comes first');
    const first = await read({ project: 'alpha' }, { scope: { kind: 'project', name: 'alpha' } });
    assert.equal(first.items.length, 25);
    assert.deepEqual(first.counts, { all: 26, published: 1, unpublished: 25, pending: 0 });
    const second = await read({ project: 'alpha', cursor: first.nextCursor! }, { scope: { kind: 'project', name: 'alpha' }, cursor: first.nextCursor! });
    assert.equal(second.nextCursor, null);
    assert.equal(new Set([...first.items, ...second.items].map(({ artifactId }) => artifactId)).size, 26);
    assert.deepEqual((await read({ unfiled: true }, { scope: { kind: 'unfiled' } })).items.map(({ title }) => title), ['Loose page edited', 'Loose draft']);
    for (const status of ['published', 'pending', 'unpublished'] as const) await read({ status }, { status });
    assert.deepEqual((await read({ q: 'NOTE' }, { q: 'NOTE' })).items.map(({ title }) => title), ['Beta note']);
    const filtered = await read({ q: 'loose', status: 'pending' }, { q: 'loose', status: 'pending' });
    assert.deepEqual(filtered.items.map(({ title }) => title), ['Loose page edited']);
    assert.deepEqual(filtered.counts, { all: 2, published: 0, unpublished: 1, pending: 1 }, 'counts ignore the status filter');

    for (const invalid of ['status=bogus', 'cursor=nonsense', `q=${'a'.repeat(257)}`, 'unfiled=yes', 'project=Alpha&unfiled=true', 'limit=1', 'status=all&status=published']) await error(await owner(`/library?${invalid}`), 400, 'invalid_input');
    assert.deepEqual((await error(await owner('/library?unfiled=yes'), 400, 'invalid_input')).details, { parameter: 'unfiled' });
    await error(await fetch(`${restBase(app.config.resource)}/library`), 401, 'unauthenticated');
    const limited = await api(app, (await grant(app, 'openid profile offline_access artifacts:write artifacts:publish')).access_token)('/library');
    assert.deepEqual((await error(limited, 403, 'forbidden')).details, { requiredScopes: ['artifacts:read'] });
    const wrongMethod = await owner('/library', 'POST', {});
    await error(wrongMethod, 405, 'method_not_allowed');
    assert.equal(wrongMethod.headers.get('allow'), 'GET');
  } finally { await app.close(); }
});

test('REST-only HTTP creates, reads, edits, publishes, paginates and exports exact retained bytes', async () => {
  const app = await fixture({ allowGuests: true, transport: 'rest' });
  try {
    const tokens = await grant(app, fullScope);
    const call = api(app, tokens.access_token);
    assert.equal((await fetch(app.config.resource, { method: 'POST' })).status, 404);
    const identity = await (await call('/identity')).json();
    assert.equal(identity.userId, app.ownerId);
    assert.equal(identity.clientId, tokens.clientId);
    const metadata = await (await fetch(protectedResourceMetadataUrl(app.config.resource))).json();
    assert.equal(metadata.resource, app.config.resource);
    const command = { requestId: 'rest-create-complete', snapshot, response: 'full' };
    const createdResponse = await call('/artifacts', 'POST', command);
    assert.equal(createdResponse.status, 201);
    const created = await createdResponse.json() as ArtifactRead;
    assert.deepEqual(created.revision.snapshot, snapshot);
    assert.equal(created.ownerId, app.ownerId);
    assert.deepEqual(await (await call('/artifacts', 'POST', command)).json(), created);
    const listing = await (await call('/artifacts?limit=1')).json();
    assert.deepEqual(listing.items.map((item: { title: string }) => item.title), ['HTTP retained artifact']);
    assert.equal(listing.nextCursor, null);
    const changed = structuredClone(snapshot);
    changed.content.text = '<h1>REST second revision</h1>';
    const update = { requestId: 'rest-update-complete', artifactId: created.artifactId, expectedRevisionId: created.headRevisionId, snapshot: changed, response: 'full' };
    const updated = await (await call(`/artifacts/${created.artifactId}`, 'PUT', update)).json() as ArtifactRead;
    assert.equal(updated.revision.sequence, 2);
    assert.deepEqual(updated.revision.snapshot.files, snapshot.files);
    assert.equal((await (await call(`/artifacts/${created.artifactId}?revisionId=${created.revision.id}`)).json()).revision.snapshot.content.text, '<h1>REST first revision</h1>');
    const compact = await (await call(`/artifacts/${created.artifactId}?response=compact`)).json();
    assert.equal(compact.revision.content.utf8Bytes, 29);
    assert.equal(Object.hasOwn(compact.revision, 'snapshot'), false);
    const history = await (await call(`/artifacts/${created.artifactId}/history?limit=1&response=summary`)).json();
    assert.equal(history.items[0].sequence, 2);
    assert.equal(history.nextBeforeSequence, 2);
    const previous = await (await call(`/artifacts/${created.artifactId}/history?beforeSequence=2`)).json();
    assert.deepEqual(previous.items.map((item: { sequence: number }) => item.sequence), [1]);
    const publish = { requestId: 'rest-publication-one', artifactId: created.artifactId, revisionId: created.revision.id, expectedPublicationVersion: 0 };
    const publication = await (await call(`/artifacts/${created.artifactId}/publication`, 'PUT', publish)).json();
    assert.equal(publication.version, 1);
    assert.equal(publication.revisionId, created.revision.id);
    assert.equal(publication.url, `https://published.example.test/a/${created.artifactId}`);
    const exported = await call(`/artifacts/${created.artifactId}/revisions/${created.revision.id}/export`);
    assert.equal(exported.headers.get('content-type'), 'application/zip');
    const bytes = Buffer.from(await exported.arrayBuffer());
    assert.equal(createHash('sha256').update(bytes).digest('hex'), exported.headers.get('x-artifact-sha256'));
    const files = unzipSync(bytes);
    assert.equal(Buffer.from(files['content.html']).toString(), '<h1>REST first revision</h1>');
    assert.deepEqual([...files['files/data/raw.bin']], [0, 1, 2, 255]);
    assert.equal(JSON.parse(Buffer.from(files['artifact.json']).toString()).revision.id, created.revision.id);
  } finally { await app.close(); }
});

test('REST validates HTTP boundaries and complete route-bound commands before store mutation', async () => {
  const app = await fixture({ allowGuests: true, transport: 'rest' });
  try {
    const tokens = await grant(app, fullScope);
    const call = api(app, tokens.access_token);
    const unauthorized = await fetch(`${restBase(app.config.resource)}/artifacts`);
    await error(unauthorized, 401, 'unauthenticated');
    assert.equal(unauthorized.headers.get('www-authenticate')?.includes('resource_metadata'), false);
    for (const query of ['limit=1&limit=2', 'limit=1.0', 'limit=+1', 'limit=1e1', 'limit=9007199254740992', 'ownerId=other']) await error(await call(`/artifacts?${query}`), 400, 'invalid_input');
    await error(await call('/artifacts', 'POST', { requestId: 'invalid-extra-actor', snapshot, actor: { userId: 'spoofed' } }), 400, 'invalid_input');
    await error(await call('/artifacts', 'POST', { requestId: 'invalid-not-complete' }), 400, 'invalid_input');
    await error(await call('/artifacts/wrong', 'PUT', { requestId: 'invalid-route-identity', artifactId: 'different', expectedRevisionId: 'revision', snapshot }), 400, 'invalid_input');
    await error(await call('/artifacts/wrong/publication', 'PUT', { requestId: 'invalid-publish-route', artifactId: 'different', revisionId: 'revision', expectedPublicationVersion: 0 }), 400, 'invalid_input');
    const unsupported = await call('/artifacts', 'DELETE');
    await error(unsupported, 405, 'method_not_allowed');
    assert.equal(unsupported.headers.get('allow'), 'GET, POST');
    await error(await fetch(`${restBase(app.config.resource)}/artifacts`, { method: 'POST', headers: { authorization: `Bearer ${tokens.access_token}`, 'content-type': 'text/plain' }, body: '{}' }), 415, 'unsupported_media_type');
    await error(await fetch(`${restBase(app.config.resource)}/artifacts`, { method: 'POST', headers: { authorization: `Bearer ${tokens.access_token}`, 'content-type': 'application/json' }, body: '{' }), 400, 'invalid_input');
    await error(await fetch(`${restBase(app.config.resource)}/artifacts`, { method: 'POST', headers: { authorization: `Bearer ${tokens.access_token}`, 'content-type': 'application/json' }, body: ' '.repeat(8_388_609) }), 413, 'request_too_large');
    let chunked = false;
    app.setResourceHandler((request) => {
      chunked = request.method === 'POST' && !request.headers.has('content-length');
      return app.resourceHandler(request);
    });
    const streamed = new ReadableStream<Uint8Array>({ start(controller) { for (let index = 0; index < 129; index++) controller.enqueue(new Uint8Array(65_536).fill(32)); controller.close(); } });
    const streamedInit = { method: 'POST', headers: { authorization: `Bearer ${tokens.access_token}`, 'content-type': 'application/json' }, body: streamed, duplex: 'half' };
    await error(await fetch(`${restBase(app.config.resource)}/artifacts`, streamedInit), 413, 'request_too_large');
    assert.equal(chunked, true);
    await error(await fetch(`${restBase(app.config.resource)}/artifacts`, { headers: { authorization: `Bearer ${tokens.access_token}`, origin: 'https://attacker.example' } }), 403, 'forbidden');
    const handler = createArtifactRestApp(app.mcpOptions, createArtifactStore(app.db, { access: app.config.access, publishOrigin: 'https://published.example.test' }));
    await error(await handler(new Request('http://attacker.example/mcp/v1/artifacts')), 400, 'invalid_host');
    assert.deepEqual(await (await call('/artifacts')).json(), { items: [], nextCursor: null });
  } finally { await app.close(); }
});

test('REST rejects custom metadata nested past 64 levels as invalid input without reporting an error', async () => {
  const app = await fixture({ transport: 'rest' });
  try {
    const reported: unknown[] = [];
    app.setResourceHandler(createArtifactRestApp(app.mcpOptions, createArtifactStore(app.db, { access: app.config.access, publishOrigin: 'https://published.example.test' }), { reportError: (failure) => reported.push(failure) }));
    const token = (await grant(app, fullScope)).access_token;
    const send = (path: string, method: string, body: string) => fetch(`${restBase(app.config.resource)}${path}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body });
    const objects = (depth: number) => '{"a":'.repeat(depth) + '0' + '}'.repeat(depth);
    const arrays = (depth: number) => '['.repeat(depth) + ']'.repeat(depth);
    const deep = (custom: string) => `{"metadata":{"title":"Deep","description":"","custom":${custom}},"content":{"kind":"text","text":"x"},"files":[]}`;
    const created = await send('/artifacts', 'POST', `{"requestId":"depth-64","snapshot":${deep(objects(64))}}`);
    assert.equal(created.status, 201);
    const read = await created.json() as ArtifactRead;
    assert.deepEqual(read.revision.snapshot.metadata.custom, JSON.parse(objects(64)));
    for (const custom of [objects(65), arrays(65), arrays(10_000)]) {
      const failure = await error(await send('/artifacts', 'POST', `{"requestId":"depth-create","snapshot":${deep(custom)}}`), 400, 'invalid_input');
      assert.deepEqual(failure.details.issues, [{ code: 'custom', path: ['snapshot', 'metadata', 'custom'], message: 'Custom metadata can nest at most 64 levels' }]);
    }
    await error(await send(`/artifacts/${read.artifactId}`, 'PUT', `{"requestId":"depth-update","artifactId":"${read.artifactId}","expectedRevisionId":"${read.headRevisionId}","snapshot":${deep(objects(10_000))}}`), 400, 'invalid_input');
    await error(await send('/batch', 'POST', `{"requestId":"depth-batch","operations":[{"op":"create","snapshot":${deep(arrays(10_000))}}]}`), 400, 'invalid_input');
    assert.equal((await (await api(app, token)('/artifacts')).json() as { items: unknown[] }).items.length, 1);
    assert.deepEqual(reported, []);
  } finally { await app.close(); }
});

test('REST and MCP share retained state, exact replay, and competing publication expectations', async () => {
  const app = await fixture({ allowGuests: true, transport: 'combined' });
  try {
    const tokens = await grant(app, fullScope);
    const call = api(app, tokens.access_token);
    const command = { requestId: 'interoperable-create', snapshot };
    const created = await (await call('/artifacts', 'POST', command)).json() as ArtifactRead;
    const fromMcp = await mcp(app, tokens.access_token, 'artifacts_read', { artifactId: created.artifactId });
    assert.deepEqual(fromMcp.structuredContent, created);
    const nextSnapshot = { ...snapshot, content: { kind: 'html', text: '<h1>MCP revision</h1>' } };
    const fromMcpUpdate = await mcp(app, tokens.access_token, 'artifacts_update', { requestId: 'mcp-after-rest-update', artifactId: created.artifactId, expectedRevisionId: created.headRevisionId, snapshot: nextSnapshot });
    const updated = fromMcpUpdate.structuredContent as ArtifactRead;
    assert.equal(updated.revision.sequence, 2);
    assert.equal((await (await call(`/artifacts/${created.artifactId}`)).json()).revision.snapshot.content.text, '<h1>MCP revision</h1>');
    const basePublish = { artifactId: created.artifactId, revisionId: updated.revision.id, expectedPublicationVersion: 0 };
    const [restPublication, mcpPublication] = await Promise.all([
      call(`/artifacts/${created.artifactId}/publication`, 'PUT', { ...basePublish, requestId: 'publication-rest-race' }),
      mcp(app, tokens.access_token, 'artifacts_publish', { ...basePublish, requestId: 'publication-mcp-race' }),
    ]);
    assert.equal(Number(restPublication.status === 200) + Number(!mcpPublication.isError), 1);
    if (restPublication.status !== 200) await error(restPublication, 409, 'conflict');
    else assert.equal((mcpPublication.structuredContent as { error: string }).error, 'conflict');
    const current = await (await call(`/artifacts/${created.artifactId}`)).json();
    assert.equal(current.publication.version, 1);
    assert.equal(current.publication.url, `https://published.example.test/a/${created.artifactId}`);
    assert.deepEqual((await mcp(app, tokens.access_token, 'artifacts_create', command)).structuredContent, created);
    await error(await call('/artifacts', 'POST', { ...command, response: 'full' }), 409, 'request_conflict');
  } finally { await app.close(); }
});

test('REST and MCP share project creation, filtering, listing, and route-bound moves', async () => {
  const app = await fixture({ allowGuests: true, transport: 'combined' });
  try {
    const tokens = await grant(app, fullScope);
    const call = api(app, tokens.access_token);
    const ids = (items: { artifactId: string }[]) => items.map((item) => item.artifactId).sort();
    const alphaResponse = await call('/artifacts', 'POST', { requestId: 'rest-project-alpha', snapshot, project: 'Alpha' });
    assert.equal(alphaResponse.status, 201);
    const alpha = await alphaResponse.json() as ArtifactRead;
    assert.equal(alpha.project, 'Alpha');
    const second = (await mcp(app, tokens.access_token, 'artifacts_create', { requestId: 'mcp-project-alpha', snapshot, project: ' ALPHA ' })).structuredContent as ArtifactRead;
    assert.equal(second.project, 'Alpha');
    assert.equal((await (await call('/artifacts', 'POST', { requestId: 'rest-project-none', snapshot })).json()).project, null);
    assert.deepEqual(await (await call('/projects')).json(), { items: [{ name: 'Alpha', artifactCount: 2 }] });
    assert.deepEqual(ids((await (await call('/artifacts?project=alpha')).json()).items), [alpha.artifactId, second.artifactId].sort());

    const move = { requestId: 'rest-project-move', artifactId: second.artifactId, project: 'Beta' };
    const moved = await call(`/artifacts/${second.artifactId}/project`, 'PUT', move);
    assert.equal(moved.status, 200);
    assert.deepEqual(await moved.json(), { artifactId: second.artifactId, project: 'Beta' });
    assert.deepEqual(await (await call(`/artifacts/${second.artifactId}/project`, 'PUT', move)).json(), { artifactId: second.artifactId, project: 'Beta' });
    await error(await call(`/artifacts/${second.artifactId}/project`, 'PUT', { ...move, project: null }), 409, 'request_conflict');
    const read = await (await call(`/artifacts/${second.artifactId}`)).json() as ArtifactRead;
    assert.equal(read.project, 'Beta');
    assert.equal(read.headRevisionId, second.headRevisionId);
    assert.deepEqual((await mcp(app, tokens.access_token, 'projects_list', {})).structuredContent, { items: [{ name: 'Alpha', artifactCount: 1 }, { name: 'Beta', artifactCount: 1 }] });
    assert.deepEqual((await mcp(app, tokens.access_token, 'artifacts_move', { requestId: 'mcp-project-clear', artifactId: alpha.artifactId, project: null })).structuredContent, { artifactId: alpha.artifactId, project: null });
    assert.deepEqual(ids(((await mcp(app, tokens.access_token, 'artifacts_list', { project: 'beta' })).structuredContent as { items: { artifactId: string }[] }).items), [second.artifactId]);
    assert.deepEqual(await (await call('/projects')).json(), { items: [{ name: 'Beta', artifactCount: 1 }] });

    await error(await call(`/artifacts/${alpha.artifactId}/project`, 'PUT', { requestId: 'rest-project-mismatch', artifactId: second.artifactId, project: 'Gamma' }), 400, 'invalid_input');
    await error(await call(`/artifacts/${alpha.artifactId}/project`, 'PUT', { requestId: 'rest-project-absent', artifactId: alpha.artifactId }), 400, 'invalid_input');
    await error(await call(`/artifacts/${alpha.artifactId}/project`, 'PUT', { requestId: 'rest-project-control', artifactId: alpha.artifactId, project: 'bell\u0007' }), 400, 'invalid_input');
    const wrongMethod = await call(`/artifacts/${alpha.artifactId}/project`);
    await error(wrongMethod, 405, 'method_not_allowed');
    assert.equal(wrongMethod.headers.get('allow'), 'PUT');
    const wrongProjectsMethod = await call('/projects', 'POST', {});
    await error(wrongProjectsMethod, 405, 'method_not_allowed');
    assert.equal(wrongProjectsMethod.headers.get('allow'), 'GET');
    await error(await call('/projects?limit=1'), 400, 'invalid_input');
    await error(await call(`/artifacts?project=${'x'.repeat(81)}`), 400, 'invalid_input');
    await error(await call('/projects/Beta'), 404, 'not_found');
    const reader = api(app, (await grant(app)).access_token);
    await error(await reader(`/artifacts/${alpha.artifactId}/project`, 'PUT', { requestId: 'rest-project-reader', artifactId: alpha.artifactId, project: 'Gamma' }), 403, 'forbidden');
    assert.deepEqual(await (await reader('/projects')).json(), { items: [{ name: 'Beta', artifactCount: 1 }] });
    await error(await api(app, (await grant(app, 'openid profile offline_access artifacts:write')).access_token)('/projects'), 403, 'forbidden');
  } finally { await app.close(); }
});

test('REST and MCP create pages with slugs and read them by project and slug', async () => {
  const app = await fixture({ allowGuests: true, transport: 'combined' });
  try {
    const tokens = await grant(app, fullScope);
    const call = api(app, tokens.access_token);
    const created = await call('/artifacts', 'POST', { requestId: 'rest-slug-rag', snapshot, project: 'Mi-Wiki', slug: 'concepts/rag' });
    assert.equal(created.status, 201);
    const rag = await created.json() as ArtifactRead;
    assert.equal(rag.slug, 'concepts/rag');
    const history = (await mcp(app, tokens.access_token, 'artifacts_create', { requestId: 'mcp-slug-history', snapshot, project: 'mi-wiki', slug: 'history' })).structuredContent as ArtifactRead;
    assert.deepEqual([history.project, history.slug], ['Mi-Wiki', 'history']);

    const conflict = await error(await call('/artifacts', 'POST', { requestId: 'rest-slug-conflict', snapshot, project: 'MI-WIKI', slug: 'concepts/rag' }), 409, 'slug_conflict');
    assert.deepEqual(conflict.details, { slug: 'concepts/rag', project: 'Mi-Wiki', artifactId: rag.artifactId });
    const mcpConflict = await mcp(app, tokens.access_token, 'artifacts_create', { requestId: 'mcp-slug-conflict', snapshot, project: 'Mi-Wiki', slug: 'history' });
    assert.equal(mcpConflict.isError, true);
    assert.deepEqual(mcpConflict.structuredContent, { error: 'slug_conflict', message: 'The slug already names an artifact in this project', slug: 'history', project: 'Mi-Wiki', artifactId: history.artifactId });
    const suffix = await error(await call('/artifacts', 'POST', { requestId: 'rest-slug-suffix', snapshot, slug: 'concepts/rag.md' }), 400, 'invalid_input');
    assert.deepEqual((suffix.details.issues as { message: string }[]).map(({ message }) => message), ['Remove the .md suffix: a slug names a page, not a file']);

    assert.deepEqual(await (await call('/lookup?project=mi-wiki&slug=concepts/rag')).json(), rag);
    assert.deepEqual(await (await call(`/lookup?project=Mi-Wiki&slug=history&revisionId=${history.revision.id}`)).json(), history, 'a slug named like an artifact subroute resolves through lookup');
    assert.deepEqual((await (await call('/lookup?project=Mi-Wiki&slug=concepts%2Frag&response=compact')).json()).revision.content, { kind: 'html', utf8Bytes: Buffer.byteLength(snapshot.content.text) });
    assert.deepEqual((await mcp(app, tokens.access_token, 'artifacts_read', { project: 'MI-WIKI', slug: 'concepts/rag' })).structuredContent, rag);
    await error(await call('/lookup?project=Mi-Wiki&slug=concepts/missing'), 404, 'not_found');
    await error(await call('/lookup?slug=concepts/rag'), 404, 'not_found');
    await error(await call('/lookup?project=Mi-Wiki'), 400, 'invalid_input');
    await error(await call(`/lookup?artifactId=${rag.artifactId}`), 400, 'invalid_input');
    await error(await call('/lookup?slug=a&slug=b'), 400, 'invalid_input');
    const wrongMethod = await call('/lookup?slug=index', 'POST', {});
    await error(wrongMethod, 405, 'method_not_allowed');
    assert.equal(wrongMethod.headers.get('allow'), 'GET');
    assert.deepEqual((await mcp(app, tokens.access_token, 'artifacts_read', { project: 'Mi-Wiki', slug: 'missing' })).structuredContent, { error: 'not_found', message: 'Artifact not found' });
    assert.equal((await mcp(app, tokens.access_token, 'artifacts_read', { artifactId: rag.artifactId, slug: 'concepts/rag' })).isError, true);

    const listed = (await (await call('/artifacts?project=Mi-Wiki')).json()).items as { artifactId: string; slug: string | null }[];
    assert.deepEqual(listed.map(({ artifactId, slug }) => [artifactId, slug]).sort(), [[rag.artifactId, 'concepts/rag'], [history.artifactId, 'history']].sort());
    await error(await api(app, (await grant(app, 'openid profile offline_access artifacts:write')).access_token)('/lookup?slug=index'), 403, 'forbidden');

    const renamed = await call(`/artifacts/${rag.artifactId}/project`, 'PUT', { requestId: 'rest-slug-rename', artifactId: rag.artifactId, slug: 'concepts/retrieval' });
    assert.deepEqual(await renamed.json(), { artifactId: rag.artifactId, project: 'Mi-Wiki' }, 'a slug-only move keeps the project');
    assert.equal((await (await call('/lookup?project=Mi-Wiki&slug=concepts/retrieval')).json()).artifactId, rag.artifactId);
    const moveConflict = await error(await call(`/artifacts/${rag.artifactId}/project`, 'PUT', { requestId: 'rest-slug-move-conflict', artifactId: rag.artifactId, slug: 'history' }), 409, 'slug_conflict');
    assert.deepEqual(moveConflict.details, { slug: 'history', project: 'Mi-Wiki', artifactId: history.artifactId });
    await error(await call(`/artifacts/${rag.artifactId}/project`, 'PUT', { requestId: 'rest-slug-move-suffix', artifactId: rag.artifactId, slug: 'concepts/rag.md' }), 400, 'invalid_input');
    assert.deepEqual((await mcp(app, tokens.access_token, 'artifacts_move', { requestId: 'mcp-slug-clear', artifactId: history.artifactId, project: 'Other', slug: null })).structuredContent, { artifactId: history.artifactId, project: 'Other' });
    assert.equal(((await mcp(app, tokens.access_token, 'artifacts_read', { artifactId: history.artifactId })).structuredContent as ArtifactRead).slug, null);
    assert.deepEqual((await mcp(app, tokens.access_token, 'artifacts_move', { requestId: 'mcp-slug-move-conflict', artifactId: history.artifactId, project: 'Mi-Wiki', slug: 'concepts/retrieval' })).structuredContent, { error: 'slug_conflict', message: 'The slug already names an artifact in this project', slug: 'concepts/retrieval', project: 'Mi-Wiki', artifactId: rag.artifactId });
  } finally { await app.close(); }
});

test('REST and MCP search owned Markdown pages and follow updates and moves', async () => {
  const app = await fixture({ transport: 'combined' });
  try {
    const tokens = await grant(app, fullScope);
    const call = api(app, tokens.access_token);
    const page = (text: string): Snapshot => ({ metadata: { title: 'Viaje', description: '' }, content: { kind: 'markdown', text }, files: [] });
    const created = await (await call('/artifacts', 'POST', { requestId: 'rest-search-create', snapshot: page('Una tarde en Envigado.'), project: 'Wiki', slug: 'viajes/envigado' })).json() as ArtifactRead;
    const hits = await (await call('/search?query=envigado')).json();
    assert.deepEqual(hits, { items: [{ artifactId: created.artifactId, project: 'Wiki', slug: 'viajes/envigado', title: 'Viaje', snippet: 'Una tarde en **Envigado**.', rank: hits.items[0].rank }], nextCursor: null });
    assert.deepEqual((await mcp(app, tokens.access_token, 'artifacts_search', { query: 'ENVIGADO', project: 'wiki' })).structuredContent, hits);

    await call(`/artifacts/${created.artifactId}`, 'PUT', { requestId: 'rest-search-update', artifactId: created.artifactId, expectedRevisionId: created.headRevisionId, snapshot: page('Una tarde en Sabaneta.') });
    await call(`/artifacts/${created.artifactId}/project`, 'PUT', { requestId: 'rest-search-move', artifactId: created.artifactId, project: 'Otro', slug: 'viajes/sabaneta' });
    assert.deepEqual((await (await call('/search?query=envigado')).json()).items, [], 'removed text no longer matches');
    assert.deepEqual((await (await call('/search?query=sabaneta&project=Otro&limit=1')).json()).items.map(({ project, slug }: { project: string; slug: string }) => [project, slug]), [['Otro', 'viajes/sabaneta']]);
    assert.deepEqual((await mcp(app, tokens.access_token, 'artifacts_search', { query: '"foo" OR NEAR(' })).structuredContent, { items: [], nextCursor: null });

    await error(await call('/search'), 400, 'invalid_input');
    await error(await call('/search?query=%20'), 400, 'invalid_input');
    await error(await call('/search?query=x&limit=26'), 400, 'invalid_input');
    await error(await call('/search?query=x&limit=two'), 400, 'invalid_input');
    await error(await call('/search?query=x&cursor=abc'), 400, 'invalid_input');
    await error(await call('/search?query=x&query=y'), 400, 'invalid_input');
    await error(await call('/search?query=x&slug=y'), 400, 'invalid_input');
    assert.equal((await call('/search?query=x', 'POST', {})).status, 405);
    await error(await api(app, (await grant(app, 'openid profile offline_access artifacts:write')).access_token)('/search?query=sabaneta'), 403, 'forbidden');
    assert.equal((await mcp(app, tokens.access_token, 'artifacts_search', { query: '' })).isError, true);
  } finally { await app.close(); }
});

test('REST and MCP apply a batch atomically and report the failing operation', async () => {
  const app = await fixture({ transport: 'combined' });
  try {
    const tokens = await grant(app, fullScope);
    const call = api(app, tokens.access_token);
    const page = (text: string): Snapshot => ({ metadata: { title: 'Página', description: '' }, content: { kind: 'markdown', text }, files: [] });
    const index = await (await call('/artifacts', 'POST', { requestId: 'rest-batch-index', snapshot: page('Índice vacío'), project: 'Wiki', slug: 'index' })).json() as ArtifactRead;
    const input = { requestId: 'rest-batch-ingest', operations: [
      { op: 'create', project: 'wiki', slug: 'concepts/rag', snapshot: page('Recuperación aumentada') },
      { op: 'update', project: 'Wiki', slug: 'index', expectedRevisionId: index.headRevisionId, snapshot: page('Índice con rag') },
    ] };
    const response = await call('/batch', 'POST', input);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const result = await response.json() as { results: { index: number; artifactId: string; revisionId: string }[] };
    assert.deepEqual(result.results.map(({ index }) => index), [0, 1]);
    assert.equal(result.results[1]!.artifactId, index.artifactId);
    assert.deepEqual((await mcp(app, tokens.access_token, 'artifacts_batch', input)).structuredContent, result, 'MCP replays the REST receipt');
    assert.deepEqual((await (await call('/search?query=recuperacion')).json()).items.map(({ slug }: { slug: string }) => slug), ['concepts/rag']);

    const stale = { requestId: 'rest-batch-stale', operations: [input.operations[0]!, { ...input.operations[1]!, snapshot: page('Nunca') }] };
    const failed = await error(await call('/batch', 'POST', { ...stale, operations: [{ ...input.operations[0]!, slug: 'concepts/llm' }, stale.operations[1]] }), 409, 'conflict');
    assert.deepEqual(failed.details, { index: 1, currentRevisionId: result.results[1]!.revisionId });
    assert.deepEqual((await mcp(app, tokens.access_token, 'artifacts_batch', stale)).structuredContent, { error: 'slug_conflict', message: 'The slug already names an artifact in this project', index: 0, slug: 'concepts/rag', project: 'Wiki', artifactId: result.results[0]!.artifactId });
    await error(await call('/batch', 'POST', { ...input, operations: input.operations.slice(0, 1) }), 409, 'request_conflict');
    await error(await call('/batch', 'POST', { requestId: 'rest-batch-empty', operations: [] }), 400, 'invalid_input');
    await error(await call('/batch', 'POST', { requestId: 'rest-batch-many', operations: Array.from({ length: 26 }, () => ({ op: 'create', snapshot: page('x') })) }), 400, 'invalid_input');
    await error(await call('/batch', 'POST', { requestId: 'rest-batch-move-empty', operations: [{ op: 'move', artifactId: index.artifactId }] }), 400, 'invalid_input');
    const collided = await error(await call('/batch', 'POST', { requestId: 'rest-batch-move-collide', operations: [{ op: 'move', from: { project: 'Wiki', slug: 'concepts/rag' }, slug: 'index' }] }), 409, 'slug_conflict');
    assert.deepEqual(collided.details, { index: 0, slug: 'index', project: 'Wiki', artifactId: index.artifactId });
    assert.equal((await call('/batch')).status, 405);
    await error(await api(app, (await grant(app, 'openid profile offline_access artifacts:read')).access_token)('/batch', 'POST', input), 403, 'forbidden');
    assert.equal((await (await call('/artifacts')).json()).items.length, 2, 'failed batches committed nothing');

    const reorganized = await mcp(app, tokens.access_token, 'artifacts_batch', { requestId: 'rest-batch-reorganize', operations: [
      { op: 'move', from: { project: 'Wiki', slug: 'concepts/rag' }, slug: 'concepts/retrieval' },
      { op: 'update', project: 'Wiki', slug: 'concepts/retrieval', expectedRevisionId: result.results[0]!.revisionId, snapshot: page('Recuperación renombrada') },
    ] });
    assert.equal((reorganized.structuredContent as typeof result).results[1]!.artifactId, result.results[0]!.artifactId, 'MCP addresses a moved page by its new slug');
    assert.deepEqual((await (await call('/search?query=renombrada')).json()).items.map(({ slug }: { slug: string }) => slug), ['concepts/retrieval']);
  } finally { await app.close(); }
});

test('two independent HTTP writers produce one head winner and one conflict without an extra revision', async () => {
  const app = await fixture({ allowGuests: true, transport: 'rest' });
  try {
    const tokens = await grant(app, fullScope);
    const call = api(app, tokens.access_token);
    const created = await (await call('/artifacts', 'POST', { requestId: 'http-writer-base', snapshot })).json() as ArtifactRead;
    const responses = await Promise.all(['Writer one', 'Writer two'].map((title, index) => call(`/artifacts/${created.artifactId}`, 'PUT', { requestId: `http-writer-${index}`, artifactId: created.artifactId, expectedRevisionId: created.headRevisionId, snapshot: { ...snapshot, metadata: { ...snapshot.metadata, title } } })));
    assert.deepEqual(responses.map((response) => response.status).sort(), [200, 409]);
    await error(responses.find((response) => response.status === 409)!, 409, 'conflict');
    const history = await (await call(`/artifacts/${created.artifactId}/history`)).json();
    assert.deepEqual(history.items.map((item: { sequence: number }) => item.sequence), [2, 1]);
  } finally { await app.close(); }
});

test('REST ownership, scopes, and central revocation apply before command receipt replay', async () => {
  const app = await fixture({ allowGuests: true, transport: 'rest' });
  try {
    const tokens = await grant(app, fullScope);
    const call = api(app, tokens.access_token);
    const command = { requestId: 'authority-create-replay', snapshot };
    const created = await (await call('/artifacts', 'POST', command)).json() as ArtifactRead;
    const writeOnly = await grant(app, 'openid profile offline_access artifacts:write');
    const writeResponse = await api(app, writeOnly.access_token)('/artifacts', 'POST', { requestId: 'write-without-read-scope', snapshot });
    assert.equal(writeResponse.status, 201);
    assert.equal((await writeResponse.json()).ownerId, app.ownerId);
    await error(await api(app, writeOnly.access_token)(`/artifacts/${created.artifactId}`), 403, 'forbidden');
    const limited = await grant(app);
    await error(await api(app, limited.access_token)('/artifacts', 'POST', command), 403, 'forbidden');
    const publication = { requestId: 'authority-publish-replay', artifactId: created.artifactId, revisionId: created.revision.id, expectedPublicationVersion: 0 };
    assert.equal((await call(`/artifacts/${created.artifactId}/publication`, 'PUT', publication)).status, 200);
    await error(await api(app, limited.access_token)(`/artifacts/${created.artifactId}/publication`, 'PUT', publication), 403, 'forbidden');
    await app.auth.api.signUpEmail({ body: { name: 'Other owner', email: 'rest-other@example.test', password: app.password } });
    await app.db.insert(artifactShare).values({ id: randomUUID(), artifactId: (await app.db.select({ id: artifact.id }).from(artifact).where(eq(artifact.ownerId, app.ownerId)).limit(1))[0]!.id, kind: 'email', value: 'rest-other@example.test', createdBy: app.ownerId, createdAt: new Date() }).onConflictDoNothing();
    const signIn = await app.auth.api.signInEmail({ body: { email: 'rest-other@example.test', password: app.password }, returnHeaders: true });
    const outsiderCookie = signIn.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ');
    const outsider = await grant({ ...app, cookie: outsiderCookie }, fullScope);
    const other = api(app, outsider.access_token);
    for (const path of [`/artifacts/${created.artifactId}`, `/artifacts/${created.artifactId}/history`, `/artifacts/${created.artifactId}/revisions/${created.revision.id}/export`]) await error(await other(path), 404, 'not_found');
    await error(await other(`/artifacts/${created.artifactId}/publication`, 'PUT', publication), 403, 'forbidden');
    const revoked = await fetch(`${app.config.origin}/revoke-all`, { method: 'POST', headers: { cookie: app.cookie, origin: app.config.origin }, redirect: 'manual' });
    assert.equal(revoked.status, 303);
    await error(await call('/artifacts', 'POST', command), 401, 'unauthenticated');
    await error(await call(`/artifacts/${created.artifactId}/publication`, 'PUT', publication), 401, 'unauthenticated');
    await error(await call(`/artifacts/${created.artifactId}`), 401, 'unauthenticated');
  } finally { await app.close(); }
});

test('canonical root audiences remain compatible', async () => {
  assert.equal(canonicalResource('https://artifacts.example'), 'https://artifacts.example');
  const app = await fixture({ allowGuests: true, transport: 'combined', resourcePath: '' });
  try {
    const tokens = await grant(app, fullScope);
    const identity = await (await api(app, tokens.access_token)('/identity')).json();
    assert.equal(identity.userId, app.ownerId);
    assert.equal((await mcp(app, tokens.access_token, 'whoami', {})).isError, undefined);
    assert.equal((await (await fetch(protectedResourceMetadataUrl(app.config.resource))).json()).resource, app.config.resource);
  } finally { await app.close(); }
});


test('lost committed HTTP create, update, and publish responses replay their exact receipts', async () => {
  const app = await fixture({ allowGuests: true, transport: 'rest' });
  try {
    const tokens = await grant(app, fullScope);
    const call = api(app, tokens.access_token);
    const create = { requestId: 'lost-response-create', snapshot };
    app.dropNextResourceResponse('POST');
    await assert.rejects(call('/artifacts', 'POST', create), /fetch failed/);
    const created = await (await call('/artifacts', 'POST', create)).json() as ArtifactRead;
    assert.equal(created.revision.sequence, 1);
    assert.equal((await (await call('/artifacts')).json()).items.length, 1);
    const update = { requestId: 'lost-response-update', artifactId: created.artifactId, expectedRevisionId: created.headRevisionId, snapshot: { ...snapshot, content: { kind: 'text', text: 'Committed despite lost HTTP response' } } };
    app.dropNextResourceResponse('PUT');
    await assert.rejects(call(`/artifacts/${created.artifactId}`, 'PUT', update), /fetch failed/);
    const updated = await (await call(`/artifacts/${created.artifactId}`, 'PUT', update)).json() as ArtifactRead;
    assert.equal(updated.revision.sequence, 2);
    assert.equal(updated.revision.snapshot.content.text, 'Committed despite lost HTTP response');
    const publish = { requestId: 'lost-response-publish', artifactId: created.artifactId, revisionId: updated.revision.id, expectedPublicationVersion: 0 };
    app.dropNextResourceResponse('PUT');
    await assert.rejects(call(`/artifacts/${created.artifactId}/publication`, 'PUT', publish), /fetch failed/);
    const publication = await (await call(`/artifacts/${created.artifactId}/publication`, 'PUT', publish)).json();
    assert.equal(publication.version, 1);
    assert.equal(publication.revisionId, updated.revision.id);
    assert.deepEqual((await (await call(`/artifacts/${created.artifactId}/history`)).json()).items.map((item: { sequence: number }) => item.sequence), [2, 1]);
    await error(await call(`/artifacts/${created.artifactId}`, 'PUT', { ...update, response: 'full' }), 409, 'request_conflict');
    await error(await call(`/artifacts/${created.artifactId}/publication`, 'PUT', { ...publish, expectedPublicationVersion: 1 }), 409, 'request_conflict');
  } finally { await app.close(); }
});

test('REST refuses a create, update, or batch past the storage quota with 413 and commits nothing', async () => {
  const app = await fixture({ transport: 'rest' });
  try {
    const call = api(app, (await grant(app, fullScope)).access_token);
    const free = 4096;
    await fillStorage(app, free);
    const created = await call('/artifacts', 'POST', { requestId: 'quota-create-fits', snapshot });
    assert.equal(created.status, 201);
    const first = await created.json() as ArtifactRead;
    const used = storageQuotaBytes - free + snapshotBytes(snapshot);
    const large: Snapshot = { ...snapshot, content: { kind: 'text', text: 'x'.repeat(free) } };
    const refused = await error(await call('/artifacts', 'POST', { requestId: 'quota-create-refused', snapshot: large }), 413, 'storage_quota');
    assert.deepEqual(refused.details, { used, requested: snapshotBytes(large), limit: storageQuotaBytes });
    await error(await call(`/artifacts/${first.artifactId}`, 'PUT', { requestId: 'quota-update-refused', artifactId: first.artifactId, expectedRevisionId: first.headRevisionId, snapshot: large }), 413, 'storage_quota');
    const half: Snapshot = { ...snapshot, content: { kind: 'text', text: 'x'.repeat(free / 2) } };
    const batch = await error(await call('/batch', 'POST', { requestId: 'quota-batch-refused', operations: [{ op: 'create', snapshot: half }, { op: 'create', snapshot: half }] }), 413, 'storage_quota');
    assert.equal(batch.details.requested, 2 * snapshotBytes(half));
    const listed = await call('/artifacts');
    assert.equal(listed.status, 200, 'reads work at the quota');
    assert.equal((await listed.json() as { items: unknown[] }).items.length, 2, 'no refused write committed');
    assert.equal((await (await call(`/artifacts/${first.artifactId}`)).json() as ArtifactRead).headRevisionId, first.headRevisionId);
  } finally { await app.close(); }
});

test('REST and MCP share a per-user limit of 30 writes and 120 requests a minute, answer 429 with Retry-After, and reset in the next window', async (t) => {
  const app = await fixture({ transport: 'combined' });
  try {
    const tokens = await grant(app, fullScope);
    const call = api(app, tokens.access_token);
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    for (let index = 0; index < 29; index++) assert.equal((await call('/artifacts', 'POST', { requestId: `rate-write-${index}`, snapshot })).status, 201);
    assert.equal((await mcp(app, tokens.access_token, 'artifacts_create', { requestId: 'rate-write-mcp', snapshot })).isError, undefined, 'MCP writes count against the same limit');
    const limited = await call('/artifacts', 'POST', { requestId: 'rate-write-refused', snapshot });
    assert.equal(limited.headers.get('retry-after'), '60');
    assert.deepEqual((await error(limited, 429, 'rate_limited')).details, { kind: 'write', limit: 30, windowSeconds: 60, retryAfter: 60 });
    const tool = await mcp(app, tokens.access_token, 'artifacts_create', { requestId: 'rate-write-mcp-refused', snapshot });
    assert.equal(tool.isError, true);
    assert.deepEqual(tool.structuredContent, { error: 'rate_limited', message: 'Too many requests', kind: 'write', limit: 30, windowSeconds: 60, retryAfter: 60 });
    let requests = 32;
    for (; ; requests++) {
      const response = await call('/artifacts');
      if (response.status !== 200) {
        assert.equal(response.headers.get('retry-after'), '60');
        assert.equal((await error(response, 429, 'rate_limited')).details.kind, 'request');
        break;
      }
      await response.body?.cancel();
    }
    assert.equal(requests, 120, 'reads keep working after the write limit until the request limit');
    t.mock.timers.tick(60_000);
    assert.equal((await call('/artifacts', 'POST', { requestId: 'rate-write-next-window', snapshot })).status, 201);
    assert.equal((await call('/artifacts')).status, 200);
  } finally { await app.close(); }
});
