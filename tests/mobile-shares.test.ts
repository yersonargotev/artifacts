import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArtifactHttpClient, HttpError, type Share } from '../packages/client/src/index.ts';
import { SessionEnded } from '../apps/mobile/src/session-state.ts';
import { message, next, send, settle, type Intent, type ShareWrite, type ShareWriteEvent } from '../apps/mobile/src/shares.ts';
import { fixture, grant } from './helpers.ts';

const fullScope = 'openid profile offline_access artifacts:read artifacts:write artifacts:publish';
const run = (events: ShareWriteEvent[], from: ShareWrite = { kind: 'idle' }) => events.reduce(next, from);
const ana: Share = { shareId: 's1', artifactId: 'a1', kind: 'email', value: 'ana@example.com', createdAt: '2026-01-01T00:00:00.000Z' };

test('an invalid email is refused inline and starts no request', () => {
  for (const email of ['', 'ana', 'ana@', 'x@localhost', `${'a'.repeat(250)}@example.com`]) {
    const write = run([{ kind: 'share', email, notify: false, requestId: 'share-request-1' }]);
    assert.deepEqual(write, { kind: 'failed', error: { kind: 'invalid-email' } });
    assert.deepEqual(message(write), { tone: 'alert', text: 'Escribe un correo electrónico válido.' });
  }
});

test('a valid email is sent trimmed and lowercased, with its request ID', () => {
  const write = run([{ kind: 'share', email: ' Ana@Example.com ', notify: true, requestId: 'share-request-1' }]);
  assert.deepEqual(write, { kind: 'sending', intent: { kind: 'share', requestId: 'share-request-1', email: 'ana@example.com', notify: true } });
});

test('a retried tap of the same failed intent reuses its request ID, and a new intent gets a new one', () => {
  const failed = run([{ kind: 'share', email: 'ana@example.com', notify: false, requestId: 'share-request-1' }, { kind: 'refused', error: { kind: 'offline' } }]);
  assert.deepEqual(run([{ kind: 'share', email: ' ANA@example.com', notify: false, requestId: 'share-request-2' }], failed), { kind: 'sending', intent: { kind: 'share', requestId: 'share-request-1', email: 'ana@example.com', notify: false } });
  assert.equal(run([{ kind: 'share', email: 'ana@example.com', notify: true, requestId: 'share-request-2' }], failed).kind, 'sending');
  const other = run([{ kind: 'share', email: 'bob@example.com', notify: false, requestId: 'share-request-2' }], failed);
  assert.equal(other.kind === 'sending' && other.intent.requestId, 'share-request-2');
  const done = run([{ kind: 'share', email: 'ana@example.com', notify: false, requestId: 'share-request-1' }, { kind: 'sent' }]);
  const again = run([{ kind: 'share', email: 'ana@example.com', notify: false, requestId: 'share-request-3' }], done);
  assert.equal(again.kind === 'sending' && again.intent.requestId, 'share-request-3');
});

test('unsharing asks first, cancel sends nothing, and confirm sends the share with its request ID', () => {
  const confirming = run([{ kind: 'ask', share: ana, requestId: 'unshare-request-1' }]);
  assert.deepEqual(confirming, { kind: 'confirming', intent: { kind: 'unshare', requestId: 'unshare-request-1', share: ana } });
  assert.deepEqual(run([{ kind: 'cancel' }], confirming), { kind: 'idle' });
  const write = run([{ kind: 'confirm' }], confirming);
  assert.deepEqual(write, { kind: 'sending', intent: { kind: 'unshare', requestId: 'unshare-request-1', share: ana } });
  const retried = run([{ kind: 'refused', error: { kind: 'offline' } }, { kind: 'ask', share: ana, requestId: 'unshare-request-2' }], write);
  assert.deepEqual(retried.kind === 'confirming' && retried.intent, confirming.kind === 'confirming' && confirming.intent, 'a retried unshare asks again with the first request ID');
});

test('a write whose answer was lost keeps its request ID through an invalid address, a cancelled removal, or another write', () => {
  const share = (email: string, requestId: string): ShareWriteEvent => ({ kind: 'share', email, notify: true, requestId });
  const lost = run([share('ana@example.com', 'share-request-1'), { kind: 'refused', error: { kind: 'offline' } }]);
  const resent = (write: ShareWrite) => (write.kind === 'sending' ? write.intent.requestId : undefined);
  assert.equal(resent(run([share('ana@', 'share-request-2'), share('ana@example.com', 'share-request-3')], lost)), 'share-request-1', 'after a typo');
  assert.equal(resent(run([{ kind: 'ask', share: ana, requestId: 'unshare-request-1' }, { kind: 'cancel' }, share('ana@example.com', 'share-request-3')], lost)), 'share-request-1', 'after a cancelled removal');
  const other = run([share('bob@example.com', 'share-request-2'), { kind: 'sent' }, share('ana@example.com', 'share-request-3')], lost);
  assert.equal(resent(other), 'share-request-1', 'after another address was shared');
  assert.equal(resent(run([{ kind: 'sent' }, share('ana@example.com', 'share-request-4')], other)), 'share-request-4', 'a settled intent gives up its request ID');
  const explained = run([share('ana@example.com', 'share-request-1'), { kind: 'refused', error: { kind: 'exists' } }, share('ana@', 'share-request-2'), share('ana@example.com', 'share-request-3')]);
  assert.equal(resent(explained), 'share-request-3', 'a refusal the server explained applied nothing, so the next tap is a new intent');
});

test('while a write is sending or confirming, other taps change nothing, and a failure never retries on its own', () => {
  const sending = run([{ kind: 'share', email: 'ana@example.com', notify: false, requestId: 'share-request-1' }]);
  assert.equal(run([{ kind: 'share', email: 'bob@example.com', notify: false, requestId: 'share-request-2' }, { kind: 'ask', share: ana, requestId: 'unshare-request-1' }, { kind: 'confirm' }, { kind: 'cancel' }], sending), sending);
  const confirming = run([{ kind: 'ask', share: ana, requestId: 'unshare-request-1' }]);
  assert.equal(run([{ kind: 'share', email: 'bob@example.com', notify: false, requestId: 'share-request-2' }, { kind: 'sent' }], confirming), confirming);
  const failed = run([{ kind: 'refused', error: { kind: 'exists' } }], sending);
  assert.equal(run([{ kind: 'sent' }, { kind: 'refused', error: { kind: 'offline' } }, { kind: 'confirm' }], failed), failed);
});

test('each outcome has a clear message', () => {
  const share: Intent = { kind: 'share', requestId: 'share-request-1', email: 'ana@example.com', notify: true };
  const unshare: Intent = { kind: 'unshare', requestId: 'unshare-request-1', share: ana };
  const texts = [
    message({ kind: 'done', intent: share }),
    message({ kind: 'done', intent: share, notification: { status: 'requested' } }),
    message({ kind: 'done', intent: share, notification: { status: 'skipped', reason: 'disabled' } }),
    message({ kind: 'done', intent: unshare }),
    message({ kind: 'failed', intent: share, error: { kind: 'offline' } }),
    message({ kind: 'failed', intent: unshare, error: { kind: 'offline' } }),
    message({ kind: 'failed', intent: share, error: { kind: 'exists' } }),
    message({ kind: 'failed', intent: share, error: { kind: 'share-limit', scope: 'artifact' } }),
    message({ kind: 'failed', intent: share, error: { kind: 'rejected', message: 'Boom' } }),
  ].map((shown) => shown?.text);
  assert.deepEqual(texts, [
    'Acceso concedido a ana@example.com.',
    'Acceso concedido a ana@example.com. Aviso por correo solicitado.',
    'Acceso concedido a ana@example.com. Los avisos por correo no están habilitados.',
    'Quitaste el acceso a ana@example.com.',
    'Sin conexión. No se pudo dar acceso a ana@example.com y nada cambió. Conéctate e inténtalo de nuevo.',
    'Sin conexión. No se pudo quitar el acceso a ana@example.com y nada cambió. Conéctate e inténtalo de nuevo.',
    'ana@example.com ya tiene acceso.',
    'Este artefacto alcanzó el límite de 100 personas con acceso. Quita un acceso antes de añadir otro.',
    'No se pudo dar acceso: Boom',
  ]);
  assert.equal(message({ kind: 'failed', intent: share, error: { kind: 'signed-out' } }), undefined);
});

test('an ended session or a 401 signs out instead of showing a write error', () => {
  const share: Intent = { kind: 'share', requestId: 'share-request-1', email: 'ana@example.com', notify: false };
  assert.deepEqual(settle(share, new SessionEnded()), { kind: 'refused', error: { kind: 'signed-out' } });
  const expired = settle(share, new HttpError(401, 'invalid_token', 'Expired'));
  assert.equal(expired.kind === 'refused' && expired.error.kind, 'signed-out');
  assert.deepEqual(settle(share, new HttpError(409, 'conflict', 'Owner share limit reached', { reason: 'share_limit', scope: 'owner', limit: 1000 })), { kind: 'refused', error: { kind: 'share-limit', scope: 'owner' } });
  assert.deepEqual(settle(share, new HttpError(409, 'request_conflict', 'Request ID already used with different arguments')), { kind: 'refused', error: { kind: 'request-conflict' } });
});

test('through the REST API, share and unshare change the owner\'s share list once, and offline changes nothing', async () => {
  const app = await fixture({ transport: 'rest' });
  try {
    const token = (await grant(app, fullScope)).access_token;
    const client = createArtifactHttpClient({ resource: app.config.resource, accessToken: token });
    let dropResponse = false;
    const lossy = createArtifactHttpClient({ resource: app.config.resource, accessToken: token, fetch: async (...args) => {
      const response = await fetch(...args);
      if (dropResponse) throw new TypeError('Network request failed');
      return response;
    } });
    const unplugged = createArtifactHttpClient({ resource: app.config.resource, accessToken: token, fetch: async () => { throw new TypeError('Network request failed'); } });
    const { artifactId } = await client.create({ requestId: 'mobile-shares-create', snapshot: { metadata: { title: 'Shared from the phone', description: 'Mobile share proof' }, content: { kind: 'html', text: '<h1>Hola</h1>' }, files: [] } });
    const listed = async () => (await client.listShares({ artifactId })).items.map((share) => share.value);

    let write = run([{ kind: 'share', email: 'ana@example.com', notify: false, requestId: 'mobile-share-offline' }]);
    assert.equal(write.kind, 'sending');
    if (write.kind !== 'sending') return;
    write = next(write, await send(unplugged, artifactId, write.intent));
    assert.deepEqual(write, { kind: 'failed', intent: { kind: 'share', requestId: 'mobile-share-offline', email: 'ana@example.com', notify: false }, error: { kind: 'offline' } });
    assert.deepEqual(await listed(), [], 'offline share changed nothing');

    dropResponse = true;
    write = next(write, { kind: 'share', email: 'Ana@example.com', notify: false, requestId: 'mobile-share-unused' });
    if (write.kind !== 'sending') return assert.fail('retry sends');
    write = next(write, await send(lossy, artifactId, write.intent));
    assert.equal(write.kind === 'failed' && 'intent' in write && write.error.kind, 'offline', 'the server applied the share but the phone lost the response');
    dropResponse = false;
    write = next(write, { kind: 'share', email: 'ana@example.com', notify: false, requestId: 'mobile-share-unused-2' });
    if (write.kind !== 'sending') return assert.fail('retry sends');
    assert.equal(write.intent.requestId, 'mobile-share-offline');
    write = next(write, await send(lossy, artifactId, write.intent));
    assert.deepEqual(message(write), { tone: 'status', text: 'Acceso concedido a ana@example.com.' }, 'the retry replays the stored result');
    assert.deepEqual(await listed(), ['ana@example.com'], 'the retried tap applied once');

    write = next(write, { kind: 'share', email: 'ana@example.com', notify: false, requestId: 'mobile-share-again' });
    if (write.kind !== 'sending') return assert.fail('a new intent sends');
    write = next(write, await send(client, artifactId, write.intent));
    assert.deepEqual(message(write), { tone: 'alert', text: 'ana@example.com ya tiene acceso.' });

    write = next(write, { kind: 'share', email: 'bob@example.com', notify: true, requestId: 'mobile-share-notify' });
    if (write.kind !== 'sending') return assert.fail('a new intent sends');
    write = next(write, await send(client, artifactId, write.intent));
    assert.deepEqual(message(write), { tone: 'status', text: 'Acceso concedido a bob@example.com. Los avisos por correo no están habilitados.' });
    assert.deepEqual(await listed(), ['ana@example.com', 'bob@example.com']);

    const [anaShare] = (await client.listShares({ artifactId })).items;
    write = next(write, { kind: 'ask', share: anaShare!, requestId: 'mobile-unshare-ana' });
    write = next(write, { kind: 'confirm' });
    if (write.kind !== 'sending') return assert.fail('confirm sends');
    write = next(write, await send(unplugged, artifactId, write.intent));
    assert.equal(write.kind === 'failed' && 'intent' in write && write.error.kind, 'offline');
    assert.deepEqual(await listed(), ['ana@example.com', 'bob@example.com'], 'offline unshare changed nothing');

    write = next(next(write, { kind: 'ask', share: anaShare!, requestId: 'mobile-unshare-unused' }), { kind: 'confirm' });
    if (write.kind !== 'sending') return assert.fail('confirm sends');
    const intent = write.intent;
    write = next(write, await send(client, artifactId, intent));
    assert.deepEqual(message(write), { tone: 'status', text: 'Quitaste el acceso a ana@example.com.' });
    assert.deepEqual(await listed(), ['bob@example.com']);
    assert.deepEqual(await send(client, artifactId, intent), { kind: 'sent' }, 'a retried unshare replays');
    assert.deepEqual(await send(client, artifactId, { ...intent, requestId: 'mobile-unshare-other-device' }), { kind: 'sent' }, 'a share another device removed counts as removed');
    assert.deepEqual(await listed(), ['bob@example.com']);
  } finally {
    await app.close();
  }
});
