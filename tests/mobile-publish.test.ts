import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArtifactHttpClient, HttpError } from '../packages/client/src/index.ts';
import type { Snapshot } from '../packages/contracts/src/index.ts';
import { afterPublish, nextPublish, publishIntent, startPublish, type Publish, type PublishEvent, type PublishIntent } from '../apps/mobile/src/publish.ts';
import { fixture, grant } from './helpers.ts';

const fullScope = 'openid profile offline_access artifacts:read artifacts:write artifacts:publish';
const snapshot = (title: string): Snapshot => ({ metadata: { title, description: 'Mobile publish' }, content: { kind: 'html', text: `<h1>${title}</h1>` }, files: [] });
const run = (events: PublishEvent[], from: Publish = { kind: 'idle' }) => events.reduce(nextPublish, from);
const intent: PublishIntent = { input: { requestId: 'mobile-publish-1', artifactId: 'a1', revisionId: 'r2', expectedPublicationVersion: 1 }, sequence: 2 };
const publication = { artifactId: 'a1', revisionId: 'r2', version: 2, url: 'https://published.example.test/a/a1' };
const offline = new HttpError(0, 'network_error', 'The server request failed');
const conflict = new HttpError(409, 'conflict', 'Publication changed', { currentPublicationVersion: 2 });

test('publishing asks for confirmation, sends once, and ends with the new publication', () => {
  assert.deepEqual(run([{ kind: 'asked', intent }]), { kind: 'confirming', intent });
  assert.deepEqual(run([{ kind: 'asked', intent }, { kind: 'cancelled' }]), { kind: 'idle' });
  const sending = run([{ kind: 'asked', intent }, { kind: 'confirmed' }]);
  assert.deepEqual(sending, { kind: 'sending', intent });
  assert.deepEqual(run([{ kind: 'confirmed' }, { kind: 'asked', intent }, { kind: 'retried' }], sending), sending, 'a second tap while sending sends nothing');
  assert.deepEqual(run([{ kind: 'published', publication }], sending), { kind: 'done', publication, sequence: 2 });
});

test('a double tap on Publicar or Reintentar starts one request', () => {
  const taps = (state: Publish, event: PublishEvent) => {
    const first = startPublish(state, event);
    const second = startPublish(first.state, event);
    return [first.request, second.request].filter(Boolean);
  };
  assert.deepEqual(taps(run([{ kind: 'asked', intent }]), { kind: 'confirmed' }), [intent]);
  assert.deepEqual(taps(run([{ kind: 'asked', intent }, { kind: 'confirmed' }, { kind: 'failed', error: offline }]), { kind: 'retried' }), [intent]);
  assert.deepEqual(startPublish({ kind: 'idle' }, { kind: 'confirmed' }), { state: { kind: 'idle' } });
});

test('a failure without network keeps the intent, and only the retry button sends it again with the same request ID', () => {
  const failed = run([{ kind: 'asked', intent }, { kind: 'confirmed' }, { kind: 'failed', error: offline }]);
  assert.deepEqual(failed, { kind: 'failed', reason: 'offline', error: offline, intent });
  assert.deepEqual(run([{ kind: 'asked', intent: { ...intent, input: { ...intent.input, requestId: 'mobile-publish-2' } } }], failed), failed);
  assert.deepEqual(run([{ kind: 'retried' }], failed), { kind: 'sending', intent });
  assert.deepEqual(run([{ kind: 'cancelled' }], failed), { kind: 'idle', unsettled: intent });
});

test('a publish whose answer was lost and was dismissed replays its request ID when the owner asks again for the same revision', () => {
  const failed = run([{ kind: 'asked', intent }, { kind: 'confirmed' }, { kind: 'failed', error: offline }]);
  const again = { input: { ...intent.input, requestId: 'mobile-publish-2' }, sequence: 2 };
  const confirmed = run([{ kind: 'cancelled' }, { kind: 'asked', intent: again }, { kind: 'cancelled' }, { kind: 'asked', intent: again }, { kind: 'confirmed' }], failed);
  assert.deepEqual(confirmed, { kind: 'sending', intent }, 'the dismissed intent is sent again, not a new one that would conflict with it');
  const newer = { input: { ...intent.input, requestId: 'mobile-publish-3', revisionId: 'r3', expectedPublicationVersion: 2 }, sequence: 3 };
  assert.deepEqual(run([{ kind: 'cancelled' }, { kind: 'asked', intent: newer }, { kind: 'confirmed' }], failed), { kind: 'sending', intent: newer }, 'another revision or version is a new intent');
});

test('after publishing, the reader shows the publication it made until a read brings a newer one, so Publicar does not offer it again', () => {
  const shown = { artifactId: 'a1', headRevisionId: 'r2', revision: { sequence: 2 }, publication: { revisionId: 'r1', version: 1, url: 'https://published.example.test/a/a1' } };
  const done = run([{ kind: 'asked', intent }, { kind: 'confirmed' }, { kind: 'published', publication }]);
  const known = afterPublish(shown, done);
  assert.deepEqual(known.publication, { revisionId: 'r2', version: 2, url: publication.url });
  assert.equal(publishIntent(known, 'mobile-publish-again'), undefined, 'the published head offers no publish');
  const reread = { ...shown, publication: { revisionId: 'r3', version: 3, url: publication.url } };
  assert.equal(afterPublish(reread, done), reread, 'a newer read wins');
  assert.equal(afterPublish({ ...shown, artifactId: 'a2' }, done).publication, shown.publication, 'another artifact keeps its own facts');
  assert.equal(afterPublish(shown, { kind: 'idle' }), shown);
});

test('a version conflict cannot be retried; a new intent from the reloaded detail can be confirmed', () => {
  const failed = run([{ kind: 'asked', intent }, { kind: 'confirmed' }, { kind: 'failed', error: conflict }]);
  assert.deepEqual(failed, { kind: 'failed', reason: 'conflict', error: conflict, intent });
  assert.deepEqual(run([{ kind: 'retried' }], failed), failed);
  const fresh = { input: { ...intent.input, requestId: 'mobile-publish-3', expectedPublicationVersion: 2 }, sequence: 2 };
  assert.deepEqual(run([{ kind: 'asked', intent: fresh }], failed), { kind: 'confirming', intent: fresh });
});

test('another server error, including a reused request ID, can be retried or dismissed', () => {
  for (const error of [new HttpError(500, 'internal_error', 'Internal error'), new HttpError(409, 'request_conflict', 'Request ID already used with different arguments')]) {
    const failed = run([{ kind: 'asked', intent }, { kind: 'confirmed' }, { kind: 'failed', error }]);
    assert.deepEqual(failed, { kind: 'failed', reason: 'rejected', error, intent });
    assert.deepEqual(run([{ kind: 'retried' }], failed), { kind: 'sending', intent });
  }
});

test('the detail offers no publish once its head revision is the published one', () => {
  const read = { artifactId: 'a1', headRevisionId: 'r2', revision: { sequence: 2 } };
  assert.deepEqual(publishIntent({ ...read, publication: null }, 'id-12345'), { input: { requestId: 'id-12345', artifactId: 'a1', revisionId: 'r2', expectedPublicationVersion: 0 }, sequence: 2 });
  assert.deepEqual(publishIntent({ ...read, publication: { revisionId: 'r1', version: 3 } }, 'id-12345')?.input.expectedPublicationVersion, 3);
  assert.equal(publishIntent({ ...read, publication: { revisionId: 'r2', version: 3 } }, 'id-12345'), undefined);
});

test('a publish intent from the compact detail publishes the head over REST, replays on retry, and conflicts after another publish', async () => {
  const app = await fixture({ transport: 'rest' });
  try {
    const client = createArtifactHttpClient({ resource: app.config.resource, accessToken: (await grant(app, fullScope)).access_token });
    const created = await client.create({ requestId: 'mobile-publish-create', snapshot: snapshot('First') });
    const detail = () => client.read({ artifactId: created.artifactId, response: 'compact' });

    const first = publishIntent(await detail(), 'mobile-publish-first')!;
    assert.deepEqual(first.input, { requestId: 'mobile-publish-first', artifactId: created.artifactId, revisionId: created.revision.id, expectedPublicationVersion: 0 });
    const published = await client.publish(first.input);
    assert.deepEqual([published.revisionId, published.version], [created.revision.id, 1]);
    assert.equal(publishIntent(await detail(), 'mobile-publish-none'), undefined, 'the published head offers no publish');

    const updated = await client.update({ requestId: 'mobile-publish-update', artifactId: created.artifactId, expectedRevisionId: created.revision.id, snapshot: snapshot('Second') });
    const second = publishIntent(await detail(), 'mobile-publish-second')!;
    assert.deepEqual([second.input.revisionId, second.input.expectedPublicationVersion, second.sequence], [updated.revision.id, 1, 2]);
    const republished = await client.publish(second.input);
    assert.deepEqual(await client.publish(second.input), republished, 'a retried tap replays the receipt instead of publishing again');
    assert.equal((await detail()).publication?.version, 2);

    const third = await client.update({ requestId: 'mobile-publish-third', artifactId: created.artifactId, expectedRevisionId: updated.revision.id, snapshot: snapshot('Third') });
    const stale = publishIntent(await detail(), 'mobile-publish-stale')!;
    await client.publish({ requestId: 'mobile-publish-out-of-band', artifactId: created.artifactId, revisionId: third.revision.id, expectedPublicationVersion: 2 });
    const error = await client.publish(stale.input).then(() => undefined, (caught: unknown) => caught);
    assert(error instanceof HttpError);
    assert.deepEqual(run([{ kind: 'asked', intent: stale }, { kind: 'confirmed' }, { kind: 'failed', error }]), { kind: 'failed', reason: 'conflict', error, intent: stale });
    assert.equal((await detail()).publication?.version, 3, 'the conflict changed nothing');

    const unreachable = createArtifactHttpClient({ resource: app.config.resource, accessToken: 'unused', fetch: async () => { throw new TypeError('Network request failed'); } });
    const fourth = await client.update({ requestId: 'mobile-publish-fourth', artifactId: created.artifactId, expectedRevisionId: third.revision.id, snapshot: snapshot('Fourth') });
    const lost = publishIntent(await detail(), 'mobile-publish-offline')!;
    const offlineError = await unreachable.publish(lost.input).then(() => undefined, (caught: unknown) => caught);
    assert(offlineError instanceof HttpError);
    const failed = run([{ kind: 'asked', intent: lost }, { kind: 'confirmed' }, { kind: 'failed', error: offlineError }]);
    assert.equal(failed.kind === 'failed' && failed.reason, 'offline');
    assert.equal((await detail()).publication?.revisionId, third.revision.id, 'offline changed nothing');
    const retried = run([{ kind: 'retried' }], failed);
    assert(retried.kind === 'sending');
    assert.deepEqual([(await client.publish(retried.intent.input)).revisionId, (await detail()).publication?.version], [fourth.revision.id, 4]);
  } finally { await app.close(); }
});
