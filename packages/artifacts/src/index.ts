import { and, asc, count, desc, eq, exists, gt, inArray, isNull, lt, lte, ne, or, sql } from 'drizzle-orm';
import { alias, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { z } from 'zod';
import { zipSync, type Zippable } from 'fflate';
import { Parser } from 'htmlparser2';
import type { AccessPolicy } from '@artifacts/config';
import { createAdmission } from '@artifacts/db/admission';
import type { Database } from '@artifacts/db';
import { artifact, artifactCommand, artifactInvitationBudget, artifactPublication, artifactRevision, artifactShare, oauthAccessToken, oauthConsent, oauthRefreshToken, publicationGrant, session, user } from '@artifacts/db/schema';
import { ArtifactError, snapshotBytes, snapshotSchema, artifactReadSchema, batchCeiling, batchResultSchema, batchSchema, consumeGrantSchema, consumePreviewSchema, createSchema, decodeFile, deleteSchema, deleteResultSchema, editSchema, exportSchema, historySchema, issueGrantSchema, libraryQuerySchema, listSchema, listSharesSchema, moveResultSchema, moveSchema, previewSchema, previewViewerSchema, publishResultSchema, publishSchema, readByIdSchema, readSchema, searchSchema, shareCommandResultSchema, shareSchema, unshareResultSchema, unshareSchema, updateSchema, viewerSchema, type Actor, type Archive, type ArtifactLibraryPage, type ArtifactLibraryQuery, type ArtifactRead, type ArtifactSummary, type BatchResult, type LeanSnapshot, type MoveResult, type PreviewGrant, type PreviewViewer, type ProjectSummary, type Publication, type Revision, type SearchResult, type Share, type ShareResult, type SharedRead, type Snapshot, type UnshareResult, type UpdateInput, type Viewer, type SharedArtifactSummary } from '@yargote/artifacts-contracts';
import { canonicalJson, sha256, sha256Hex } from '@yargote/artifacts-contracts/serialization';
import { createAccess, isBusy, isConstraint, retryBusy, writeTransaction, type Connection } from './access.ts';
import { createPanel } from './panel/index.ts';
import { planBatch } from './batch.ts';
import { needsHead, restoreSnapshot } from './restore.ts';
import { projectKey } from './panel/model.ts';
import { editSnapshot, revision, revisionMetadata } from './revision.ts';
import { designVersion, expandPage, renderPage } from './page/index.ts';
import { displayName, invitation, type InvitationSender } from './invitation.ts';
import { createThrottle, requireStorage, storageGuard } from './limits.ts';

// drizzle-kit does not model FTS5, so the table lives here instead of schema.ts and migration 0006 creates it by hand.
const artifactSearch = sqliteTable('artifact_search', { artifactId: text('artifact_id').notNull(), title: text('title').notNull(), description: text('description').notNull(), body: text('body').notNull() });

function htmlText(html: string): string {
  const chunks: string[] = [];
  let hidden = 0;
  // A space at every tag boundary keeps <p>a</p><p>b</p> as two words.
  const parser = new Parser({
    onopentagname(name) { chunks.push(' '); if (name === 'script' || name === 'style') hidden++; },
    onclosetag(name) { chunks.push(' '); if ((name === 'script' || name === 'style') && hidden > 0) hidden--; },
    ontext(text) { if (hidden === 0) chunks.push(text); },
  });
  parser.end(html);
  return chunks.join('').replace(/\s+/g, ' ').trim();
}

// The canvas JSON of a design is layout, not prose, so a design is found by its metadata alone.
const searchBody: Record<Snapshot['content']['kind'], (snapshot: Snapshot) => string> = {
  markdown: ({ content }) => content.text,
  text: ({ content }) => content.text,
  html: ({ content }) => htmlText(content.text),
  design: () => '',
  page: (snapshot) => htmlText(expandPage(snapshot)),
};

const searchRow = (artifactId: string, snapshot: Snapshot) => ({ artifactId, title: snapshot.metadata.title, description: snapshot.metadata.description, body: searchBody[snapshot.content.kind](snapshot) });

async function indexHead(connection: Connection, artifactId: string, snapshot: Snapshot) {
  await connection.delete(artifactSearch).where(eq(artifactSearch.artifactId, artifactId));
  await connection.insert(artifactSearch).values(searchRow(artifactId, snapshot));
}

type Statement = Parameters<Database['$client']['batch']>[0][number];
const statement = (query: { toSQL(): { sql: string; params: unknown[] } }): Statement => {
  const { sql, params } = query.toSQL();
  return { sql, args: params as Extract<Statement, { args?: unknown }>['args'] };
};
// A write batch cannot branch on a row count, so a move that left its artifact elsewhere or under another head fails a NOT NULL constraint and the store plans again. changes() is no substitute, because an FTS5 insert earlier in the batch keeps a later unmatched update from resetting it.
const moved = (ownerId: string, write: { artifactId: string; revisionId: string; project: string | null; slug: string | null }): Statement => ({
  sql: 'insert into artifact_command (owner_id) select null where not exists (select 1 from artifact where id = ? and owner_id = ? and head_revision_id = ? and project is ? and slug is ?)',
  args: [write.artifactId, ownerId, write.revisionId, write.project, write.slug],
});
// Projects group by letter case but the slug index compares spellings exactly. The batch fails when the owner holds a spelling outside the ones it read and placed. It also fails when it placed a spelling the project read missed for a project known by another spelling, because the project and page reads ran at different moments; an empty list fails on the batch's own placed rows. A split the read already held is older data that the batch leaves as it is.
const spelled = (ownerId: string, read: string[], placed: string[]): Statement => {
  const known = [...new Set([...read, ...placed])];
  const skewed = placed.some((name) => !read.includes(name) && known.some((other) => other !== name && projectKey(other) === projectKey(name)));
  return {
    sql: 'insert into artifact_command (owner_id) select null where exists (select 1 from artifact where owner_id = ? and project not in (select value from json_each(?)))',
    args: [ownerId, JSON.stringify(skewed ? [] : known)],
  };
};
const held = alias(artifact, 'held');

export async function reindexSearch(db: Database): Promise<number> {
  let reindexed = 0;
  for (let last = ''; ;) {
    const page = await db.select({ id: artifact.id }).from(artifact).where(gt(artifact.id, last)).orderBy(asc(artifact.id)).limit(100);
    // One transaction per artifact rereads its head, so a concurrent update is never overwritten with a stale snapshot.
    for (const { id } of page) {
      const indexed = await writeTransaction(db, async (connection) => {
        const [head] = await connection.select({ revision: artifactRevision }).from(artifact)
          .innerJoin(artifactRevision, and(eq(artifactRevision.artifactId, artifact.id), eq(artifactRevision.id, artifact.headRevisionId)))
          .where(eq(artifact.id, id)).limit(1);
        if (!head) return false;
        await indexHead(connection, id, revision(head.revision).snapshot);
        return true;
      });
      if (indexed) reindexed++;
    }
    if (page.length < 100) return reindexed;
    last = page.at(-1)!.id;
  }
}

// Quoting every whitespace-separated chunk turns FTS5 operators in user input into plain terms, and adjacent phrases mean AND.
const matchExpression = (query: string) => query.split(/\s+/).map((term) => `"${term.replaceAll('"', '""')}"`).join(' ');

const artifactReceiptSchema = artifactReadSchema.extend({ project: artifactReadSchema.shape.project.default(null), slug: artifactReadSchema.shape.slug.default(null) });

// A list cursor is the keyset of the last item, "<created_at in ms>.<artifact ID>", so it outlives the deletion of that artifact.
const listCursor = (row: { createdAt: Date; id: string }) => `${row.createdAt.getTime()}.${row.id}`;
function listAfter(cursor: string) {
  const [time, artifactId] = cursor.split('.') as [string, string];
  const createdAt = new Date(Number(time));
  return or(lt(artifact.createdAt, createdAt), and(eq(artifact.createdAt, createdAt), lt(artifact.id, artifactId)));
}
export function createArtifactStore(db: Database, options: { publishOrigin: string; access: AccessPolicy; sendInvitation?: InvitationSender }) {
  const admission = createAdmission(db, options.access);
  const panel = createPanel(db, options);
  const { read, authorize, requireScope, sessionReads, admitted, command, receipt, replay, projectSpelling, ownedProjects, bySlug, claimSlug, publicationUrl: urlFor, callback, previewCallback } = createAccess(db, options);
  const publication = (artifactId: string, row: typeof artifactPublication.$inferSelect | undefined): Publication | null => row ? { revisionId: row.revisionId, version: row.version, url: urlFor(artifactId) } : null;
  const summary = (row: { artifact: typeof artifact.$inferSelect; title: string; publication: typeof artifactPublication.$inferSelect | null }): ArtifactSummary => ({ artifactId: row.artifact.id, title: row.title, headRevisionId: row.artifact.headRevisionId, createdAt: row.artifact.createdAt.toISOString(), project: row.artifact.project, slug: row.artifact.slug, publication: publication(row.artifact.id, row.publication ?? undefined) });
  const shareOf = (row: typeof artifactShare.$inferSelect): Share => ({ shareId: row.id, artifactId: row.artifactId, kind: row.kind, value: row.value, createdAt: row.createdAt.toISOString() });

  async function owned(connection: Connection, ownerId: string, artifactId: string) {
    const [found] = await connection.select().from(artifact).where(and(eq(artifact.id, artifactId), eq(artifact.ownerId, ownerId))).limit(1);
    if (!found) throw new ArtifactError('not_found', 'Artifact not found');
    return found;
  }

  function viewable(connection: Connection, userId: string, artifactId: string) {
    const sharedWithViewer = connection.select({ id: artifactShare.id }).from(artifactShare)
      .innerJoin(user, and(eq(user.id, userId), eq(user.emailVerified, true)))
      .where(and(eq(artifactShare.artifactId, artifact.id), eq(artifactShare.kind, 'email'), eq(artifactShare.value, sql`lower(${user.email})`)));
    return connection.select().from(artifact).where(and(eq(artifact.id, artifactId), or(eq(artifact.ownerId, userId), exists(sharedWithViewer)))).limit(1);
  }

  const publicationRow = (artifactId: string) => db.select().from(artifactPublication).where(eq(artifactPublication.artifactId, artifactId)).limit(1);

  // A guest's credentials outlive their admission, so a later share would revive them; deleting them makes a new share require a new sign-in.
  async function revokeUnadmitted(connection: Connection, emails: readonly string[]) {
    for (const email of new Set(emails)) {
      if (await admission.email(email, connection)) continue;
      const ids = (await connection.select({ id: user.id }).from(user).where(eq(sql`lower(${user.email})`, email))).map(({ id }) => id);
      if (!ids.length) continue;
      await connection.delete(session).where(inArray(session.userId, ids));
      await connection.delete(oauthAccessToken).where(inArray(oauthAccessToken.userId, ids));
      await connection.delete(oauthRefreshToken).where(inArray(oauthRefreshToken.userId, ids));
      await connection.delete(oauthConsent).where(inArray(oauthConsent.userId, ids));
    }
  }

  async function readArtifact(connection: Connection, found: typeof artifact.$inferSelect, revisionId = found.headRevisionId): Promise<ArtifactRead> {
    const [row] = await connection.select().from(artifactRevision).where(and(eq(artifactRevision.artifactId, found.id), eq(artifactRevision.id, revisionId))).limit(1);
    if (!row) throw new ArtifactError('not_found', 'Revision not found');
    const [selected] = await connection.select().from(artifactPublication).where(eq(artifactPublication.artifactId, found.id)).limit(1);
    return artifactRead(found, row, selected);
  }

  const artifactRead = (found: typeof artifact.$inferSelect, row: typeof artifactRevision.$inferSelect, selected: typeof artifactPublication.$inferSelect | undefined): ArtifactRead => ({ artifactId: found.id, ownerId: found.ownerId, headRevisionId: found.headRevisionId, project: found.project, slug: found.slug, publication: publication(found.id, selected), revision: revision(row) });

  async function readOwned(connection: Connection, ownerId: string, artifactId: string, revisionId?: string): Promise<ArtifactRead> {
    return readArtifact(connection, await owned(connection, ownerId, artifactId), revisionId);
  }

  async function located(connection: Connection, ownerId: string, target: { artifactId?: string; project?: string; slug?: string }) {
    if (target.artifactId !== undefined) return owned(connection, ownerId, target.artifactId);
    const project = target.project === undefined ? null : await projectSpelling(connection, ownerId, target.project);
    const found = await bySlug(connection, ownerId, project, target.slug!);
    if (!found) throw new ArtifactError('not_found', 'Artifact not found');
    return found;
  }

  // update and edit both commit here, so they share the head guard, the storage check, and the search row.
  async function commitHead(connection: Connection, actor: Actor, current: ArtifactRead, expectedRevisionId: string, next: (head: Snapshot) => LeanSnapshot): Promise<ArtifactRead> {
    if (current.headRevisionId !== expectedRevisionId) throw new ArtifactError('conflict', 'Artifact head changed', { currentRevisionId: current.headRevisionId });
    const snapshot = restoreSnapshot(next(current.revision.snapshot), current.revision);
    const text = canonicalJson(snapshot);
    await requireStorage(connection, actor.userId, snapshotBytes(snapshot));
    const revisionId = crypto.randomUUID();
    await connection.insert(artifactRevision).values({ id: revisionId, artifactId: current.artifactId, parentRevisionId: current.headRevisionId, sequence: current.revision.sequence + 1, authorUserId: actor.userId, authorClientId: actor.clientId, createdAt: new Date(), sha256: await sha256(text), ...revisionMetadata(snapshot), snapshot: text });
    const changed = await connection.update(artifact).set({ headRevisionId: revisionId }).where(and(eq(artifact.id, current.artifactId), eq(artifact.ownerId, actor.userId), eq(artifact.headRevisionId, expectedRevisionId))).returning({ id: artifact.id });
    if (changed.length !== 1) throw new ArtifactError('conflict', 'Artifact head changed');
    await indexHead(connection, current.artifactId, snapshot);
    return readOwned(connection, actor.userId, current.artifactId);
  }

  // A grant reads in one batch outside any transaction and writes in a second. A row that vanishes in between fails a foreign key, and the second attempt's reads report why.
  async function grant(actor: Actor, artifactId: string, requestedRevisionId: string | undefined, revisionFor: (found: typeof artifact.$inferSelect, published: Publication | null) => string, binding: (revisionId: string) => { state: string; callback: string }) {
    requireScope(actor, 'artifacts:read');
    const code = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
    const codeHash = await sha256(code);
    for (let attempt = 0; ; attempt++) {
      const [[live], [account], [found], [selected], held] = await db.batch([
        ...sessionReads(actor.userId, actor.sessionId),
        viewable(db, actor.userId, artifactId),
        publicationRow(artifactId),
        db.select({ id: artifactRevision.id }).from(artifactRevision).where(and(eq(artifactRevision.artifactId, artifactId), inArray(artifactRevision.id, requestedRevisionId ? [requestedRevisionId] : []))).limit(1),
      ]);
      const current = await admitted(live, account);
      if (!found) throw new ArtifactError('not_found', 'Artifact not found');
      const revisionId = revisionFor(found, publication(artifactId, selected));
      // The head and the published revision exist by foreign key, so only a requested revision needs the held row.
      if (requestedRevisionId && !held.length) throw new ArtifactError('not_found', 'Revision not found');
      const now = Date.now();
      const expiresAt = Math.min(now + 60_000, current.expiresAt.getTime());
      try {
        await retryBusy(() => db.batch([
          db.delete(publicationGrant).where(lte(publicationGrant.expiresAt, new Date(now))),
          db.insert(publicationGrant).values({ codeHash, ...binding(revisionId), artifactId, userId: actor.userId, sessionId: actor.sessionId, expiresAt: new Date(expiresAt) }),
        ]));
        return { code, revisionId, expiresAt };
      } catch (error) {
        if (attempt > 0 || !isConstraint(error)) throw error;
      }
    }
  }

  // The delete claims the grant before the checks, so a grant that fails them is spent too. A refused grant could only be redeemed later if access returned within its 60 s.
  async function consume(code: string, binding: { state: string; artifactId: string; callback: string }): Promise<Viewer> {
    const codeHash = await sha256(code);
    const [claimed] = await retryBusy(() => db.delete(publicationGrant)
      .where(and(eq(publicationGrant.codeHash, codeHash), eq(publicationGrant.state, binding.state), eq(publicationGrant.artifactId, binding.artifactId), eq(publicationGrant.callback, binding.callback), gt(publicationGrant.expiresAt, new Date())))
      .returning());
    const invalid = new ArtifactError('invalid_grant', 'Publication grant is invalid or expired');
    if (!claimed) throw invalid;
    const [[live], [account], [found]] = await db.batch([...sessionReads(claimed.userId, claimed.sessionId), viewable(db, claimed.userId, binding.artifactId)]);
    if (!live || !account || !found || !await admission.email(account.email)) throw invalid;
    return { artifactId: binding.artifactId, userId: claimed.userId, sessionId: claimed.sessionId, expiresAt: Math.min(Date.now() + 60 * 60_000, live.expiresAt.getTime()) };
  }

  // One batch outside any transaction reads the session, the artifact, its publication, and the revision, so a viewer read never waits for the write lock.
  async function viewerRead(viewer: Viewer, requestedRevisionId: string | undefined, revisionFor: (found: typeof artifact.$inferSelect, published: Publication | null) => string | undefined): Promise<ArtifactRead | SharedRead> {
    const candidate = sql`coalesce(${requestedRevisionId ?? null}, (select ${artifactPublication.revisionId} from ${artifactPublication} where ${artifactPublication.artifactId} = ${viewer.artifactId}))`;
    const [[live], [account], [found], [selected], [row], [owner]] = await db.batch([
      ...sessionReads(viewer.userId, viewer.sessionId),
      viewable(db, viewer.userId, viewer.artifactId),
      publicationRow(viewer.artifactId),
      db.select().from(artifactRevision).where(and(eq(artifactRevision.artifactId, viewer.artifactId), eq(artifactRevision.id, candidate))).limit(1),
      db.select({ name: user.name }).from(artifact).innerJoin(user, eq(user.id, artifact.ownerId)).where(eq(artifact.id, viewer.artifactId)).limit(1),
    ]);
    await admitted(live, account);
    if (!found) throw new ArtifactError('not_found', 'Artifact not found');
    const published = publication(viewer.artifactId, selected);
    const revisionId = revisionFor(found, published);
    if (!revisionId) throw new ArtifactError('not_found', 'Published revision not found');
    if (!row || row.id !== revisionId) throw new ArtifactError('not_found', 'Revision not found');
    const read = artifactRead(found, row, selected);
    if (found.ownerId === viewer.userId) return read;
    return { artifactId: read.artifactId, ownerName: displayName(owner!.name), publication: published!, revision: { id: read.revision.id, createdAt: read.revision.createdAt, sha256: read.revision.sha256, snapshot: read.revision.snapshot } };
  }

  const store = {
    throttle: createThrottle(db),

    async create(actor: Actor, value: z.input<typeof createSchema>): Promise<ArtifactRead> {
      const input = createSchema.parse(value);
      const restored = restoreSnapshot(input.snapshot, null);
      const snapshot = canonicalJson(restored);
      const digest = await sha256(snapshot);
      return command(actor, 'artifacts:write', 'create', input, artifactReceiptSchema, async (connection) => {
        const artifactId = crypto.randomUUID();
        const revisionId = crypto.randomUUID();
        const createdAt = new Date();
        const project = input.project === undefined ? null : await projectSpelling(connection, actor.userId, input.project);
        const slug = input.slug ?? null;
        await claimSlug(connection, actor.userId, project, slug);
        await requireStorage(connection, actor.userId, snapshotBytes(restored));
        await connection.insert(artifact).values({ id: artifactId, ownerId: actor.userId, headRevisionId: revisionId, createdAt, project, slug });
        await connection.insert(artifactRevision).values({ id: revisionId, artifactId, parentRevisionId: null, sequence: 1, authorUserId: actor.userId, authorClientId: actor.clientId, createdAt, sha256: digest, ...revisionMetadata(restored), snapshot });
        await indexHead(connection, artifactId, restored);
        return readOwned(connection, actor.userId, artifactId);
      });
    },

    async read(actor: Actor, value: z.input<typeof readSchema>): Promise<ArtifactRead> {
      const input = readSchema.parse(value);
      return read(async (connection) => {
        await authorize(connection, actor, 'artifacts:read');
        return readArtifact(connection, await located(connection, actor.userId, input), input.revisionId);
      });
    },

    async update(actor: Actor, value: UpdateInput): Promise<ArtifactRead> {
      const input = updateSchema.parse(value);
      return command(actor, 'artifacts:write', 'update', input, artifactReceiptSchema, async (connection) =>
        commitHead(connection, actor, await readOwned(connection, actor.userId, input.artifactId), input.expectedRevisionId, () => input.snapshot));
    },

    async edit(actor: Actor, value: z.input<typeof editSchema>): Promise<ArtifactRead> {
      const input = editSchema.parse(value);
      return command(actor, 'artifacts:write', 'edit', input, artifactReceiptSchema, async (connection) =>
        commitHead(connection, actor, await readArtifact(connection, await located(connection, actor.userId, input)), input.expectedRevisionId, (head) => editSnapshot(head, input)));
    },

    async batch(actor: Actor, value: z.input<typeof batchSchema>): Promise<BatchResult> {
      const input = batchSchema.parse(value);
      const payloadHash = await sha256(canonicalJson({ kind: 'batch', input }));
      const heads = input.operations.some((operation) => operation.op === 'edit' || (operation.op === 'update' && needsHead(operation.snapshot)));
      const ids = input.operations.flatMap((operation) => operation.op !== 'create' && operation.artifactId !== undefined ? [operation.artifactId] : []);
      const slugs = input.operations.flatMap((operation) => [operation.slug, operation.op === 'move' ? operation.from?.slug : undefined].filter((slug) => typeof slug === 'string'));
      // The writes travel as one batch request instead of an interactive transaction, so every read is repeated after a write that a stale read let through.
      for (let conflicts = 0, busy = 0; ;) {
        await authorize(db, actor, 'artifacts:write');
        const [stored, projects, pages] = await Promise.all([
          replay(db, actor.userId, input.requestId, payloadHash, batchResultSchema),
          ownedProjects(db, actor.userId),
          ids.length || slugs.length
            // Only an edit, or an update with markers, elided files or a page or Markdown without a theme, needs the head snapshot, so any other batch leaves the column unread.
            ? db.select({ artifactId: artifact.id, project: artifact.project, slug: artifact.slug, headRevisionId: artifact.headRevisionId, sequence: artifactRevision.sequence, snapshot: heads ? artifactRevision.snapshot : sql<string>`''` }).from(artifact)
              .innerJoin(artifactRevision, and(eq(artifactRevision.artifactId, artifact.id), eq(artifactRevision.id, artifact.headRevisionId)))
              // A move that keeps its slug checks the destination under the slug that its artifact already holds.
              .where(and(eq(artifact.ownerId, actor.userId), or(ids.length ? inArray(artifact.id, ids) : undefined, slugs.length ? inArray(artifact.slug, slugs) : undefined, ids.length ? inArray(artifact.slug, db.select({ slug: held.slug }).from(held).where(and(eq(held.ownerId, actor.userId), inArray(held.id, ids)))) : undefined)))
            : [],
        ]);
        if (stored) return stored.result;
        const { results, writes } = planBatch(input.operations, projects.map(({ name }) => name), pages.map((page) => {
          let head: Snapshot | undefined;
          return { ...page, snapshot: () => head ??= snapshotSchema.parse(JSON.parse(page.snapshot)) };
        }), () => crypto.randomUUID());
        const requested = writes.reduce((total, write) => total + (write.op === 'move' ? 0 : snapshotBytes(write.snapshot)), 0);
        if (requested > batchCeiling.bytes) throw new z.ZodError([{ code: 'custom', path: ['operations'], message: batchCeiling.message }]);
        if (requested) await requireStorage(db, actor.userId, requested);
        const createdAt = new Date();
        const author = { authorUserId: actor.userId, authorClientId: actor.clientId, createdAt };
        // Each guard fails the batch when a read no longer holds: the revision sequence index for a concurrent update, the revision foreign key for a delete, the slug index for a claimed slug, the moved check for a concurrent move, update, or delete, the spelled check for a concurrent new project spelling, the storage guard for a concurrent write that used up the quota, and the receipt key for a raced retry.
        const statements = writes.flatMap((write) => {
          if (write.op === 'move') return [
            statement(db.update(artifact).set({ project: write.project, slug: write.slug }).where(and(eq(artifact.id, write.artifactId), eq(artifact.ownerId, actor.userId), write.from.project === null ? isNull(artifact.project) : eq(artifact.project, write.from.project), write.from.slug === null ? isNull(artifact.slug) : eq(artifact.slug, write.from.slug)))),
            moved(actor.userId, write),
          ];
          const text = canonicalJson(write.snapshot);
          const digest = sha256Hex(text);
          if (write.op === 'create') return [
            statement(db.insert(artifact).values({ id: write.artifactId, ownerId: actor.userId, headRevisionId: write.revisionId, createdAt, project: write.project, slug: write.slug })),
            statement(db.insert(artifactRevision).values({ id: write.revisionId, artifactId: write.artifactId, parentRevisionId: null, sequence: 1, ...author, sha256: digest, ...revisionMetadata(write.snapshot), snapshot: text })),
            statement(db.insert(artifactSearch).values(searchRow(write.artifactId, write.snapshot))),
          ];
          return [
            statement(db.insert(artifactRevision).values({ id: write.revisionId, artifactId: write.artifactId, parentRevisionId: write.parentRevisionId, sequence: write.sequence, ...author, sha256: digest, ...revisionMetadata(write.snapshot), snapshot: text })),
            statement(db.update(artifact).set({ headRevisionId: write.revisionId }).where(and(eq(artifact.id, write.artifactId), eq(artifact.ownerId, actor.userId), eq(artifact.headRevisionId, write.parentRevisionId)))),
            statement(db.delete(artifactSearch).where(eq(artifactSearch.artifactId, write.artifactId))),
            statement(db.insert(artifactSearch).values(searchRow(write.artifactId, write.snapshot))),
          ];
        });
        const placed = writes.flatMap((write) => write.op !== 'update' && write.project !== null ? [write.project] : []);
        if (placed.length) statements.push(spelled(actor.userId, projects.map(({ name }) => name), placed));
        if (requested) statements.push(storageGuard(actor.userId));
        statements.push(statement(db.insert(artifactCommand).values({ ownerId: actor.userId, requestId: input.requestId, payloadHash, result: canonicalJson({ results }), createdAt })));
        try {
          await db.$client.batch(statements, 'write');
          return { results };
        } catch (error) {
          if (isConstraint(error) && conflicts++ < 2) continue;
          if (isBusy(error) && busy < 5) {
            await new Promise((resolve) => setTimeout(resolve, 10 * 2 ** busy++));
            continue;
          }
          throw error;
        }
      }
    },

    async publish(actor: Actor, value: z.input<typeof publishSchema>) {
      const input = publishSchema.parse(value);
      return command(actor, 'artifacts:publish', 'publish', input, publishResultSchema, async (connection) => {
        const current = await readOwned(connection, actor.userId, input.artifactId, input.revisionId);
        const version = current.publication?.version ?? 0;
        if (version !== input.expectedPublicationVersion) throw new ArtifactError('conflict', 'Publication changed', { currentPublicationVersion: version });
        if (current.publication?.revisionId === input.revisionId) return { artifactId: input.artifactId, ...current.publication };
        const values = { artifactId: input.artifactId, revisionId: input.revisionId, version: version + 1 };
        if (version === 0) await connection.insert(artifactPublication).values(values);
        else {
          const changed = await connection.update(artifactPublication).set(values).where(and(eq(artifactPublication.artifactId, input.artifactId), eq(artifactPublication.version, input.expectedPublicationVersion))).returning({ version: artifactPublication.version });
          if (changed.length !== 1) throw new ArtifactError('conflict', 'Publication changed');
        }
        return { ...values, url: urlFor(input.artifactId) };
      });
    },

    async share(actor: Actor, value: z.input<typeof shareSchema>): Promise<ShareResult> {
      const input = shareSchema.parse(value);
      const committed = await receipt(actor, 'artifacts:publish', 'share', input, shareCommandResultSchema, async (connection) => {
        await owned(connection, actor.userId, input.artifactId);
        let [row] = await connection.select().from(artifactShare).where(and(eq(artifactShare.artifactId, input.artifactId), eq(artifactShare.kind, 'email'), eq(artifactShare.value, input.email))).limit(1);
        if (row && input.requireNew) throw new ArtifactError('conflict', 'Access already exists', { reason: 'share_exists' });
        if (!row) {
          const [artifactCount] = await connection.select({ total: count() }).from(artifactShare).where(eq(artifactShare.artifactId, input.artifactId));
          if (artifactCount!.total >= 100) throw new ArtifactError('conflict', 'Artifact share limit reached', { reason: 'share_limit', scope: 'artifact', limit: 100 });
          const [ownerCount] = await connection.select({ total: count() }).from(artifactShare).innerJoin(artifact, eq(artifact.id, artifactShare.artifactId)).where(eq(artifact.ownerId, actor.userId));
          if (ownerCount!.total >= 1000) throw new ArtifactError('conflict', 'Owner share limit reached', { reason: 'share_limit', scope: 'owner', limit: 1000 });
          row = { id: crypto.randomUUID(), artifactId: input.artifactId, kind: 'email', value: input.email, createdBy: actor.userId, createdAt: new Date(), notifiedAt: null };
          await connection.insert(artifactShare).values(row);
        }
        const result: ShareResult = shareOf(row);
        if (!input.notify) return result;
        if (!options.sendInvitation) return { ...result, notification: { status: 'skipped' as const, reason: 'disabled' as const } };
        const [clock] = await connection.select({ now: sql<number>`cast(unixepoch('subsecond') * 1000 as integer)`, day: sql<string>`date('now')`, retryAt: sql<string>`strftime('%Y-%m-%dT00:00:00.000Z', 'now', '+1 day')` }).from(artifact).where(eq(artifact.id, input.artifactId));
        const shareRetryAt = row.notifiedAt ? row.notifiedAt.getTime() + 86_400_000 : 0;
        if (clock!.now < shareRetryAt) return { ...result, notification: { status: 'skipped' as const, reason: 'rate_limited' as const, retryAt: new Date(shareRetryAt).toISOString() } };
        const [budget] = await connection.select().from(artifactInvitationBudget).where(eq(artifactInvitationBudget.ownerId, actor.userId));
        const used = budget?.day === clock!.day ? budget.used : 0;
        if (used >= 100) return { ...result, notification: { status: 'skipped' as const, reason: 'rate_limited' as const, retryAt: clock!.retryAt } };
        const values = { ownerId: actor.userId, day: clock!.day, used: used + 1 };
        if (budget) await connection.update(artifactInvitationBudget).set(values).where(eq(artifactInvitationBudget.ownerId, actor.userId));
        else await connection.insert(artifactInvitationBudget).values(values);
        await connection.update(artifactShare).set({ notifiedAt: new Date(clock!.now) }).where(eq(artifactShare.id, row.id));
        return { ...result, notification: { status: 'requested' as const } };
      });
      if (committed.fresh && committed.result.notification?.status === 'requested') {
        const deadline = new AbortController();
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            (async () => {
              const [current] = await db.select({ recipient: artifactShare.value, ownerName: user.name }).from(artifactShare)
                .innerJoin(artifact, and(eq(artifact.id, artifactShare.artifactId), eq(artifact.ownerId, actor.userId)))
                .innerJoin(user, eq(user.id, artifact.ownerId))
                .where(and(eq(artifactShare.id, committed.result.shareId), eq(artifactShare.artifactId, input.artifactId), eq(artifactShare.kind, 'email'), eq(artifactShare.value, input.email))).limit(1);
              deadline.signal.throwIfAborted();
              if (current) await options.sendInvitation!(invitation(current.recipient, current.ownerName, urlFor(input.artifactId)));
            })(),
            new Promise<never>((_, reject) => { timer = setTimeout(() => { deadline.abort(); reject(new Error('Invitation attempt timed out')); }, 10_000); }),
          ]);
        } catch { console.error('Artifact invitation attempt failed'); }
        finally { clearTimeout(timer); }
      }
      return committed.result;
    },

    async unshare(actor: Actor, value: z.input<typeof unshareSchema>): Promise<UnshareResult> {
      const input = unshareSchema.parse(value);
      return command(actor, 'artifacts:publish', 'unshare', input, unshareResultSchema, async (connection) => {
        await owned(connection, actor.userId, input.artifactId);
        const removed = await connection.delete(artifactShare).where(and(eq(artifactShare.id, input.shareId), eq(artifactShare.artifactId, input.artifactId))).returning({ shareId: artifactShare.id, value: artifactShare.value });
        if (removed.length !== 1) throw new ArtifactError('not_found', 'Share not found');
        await revokeUnadmitted(connection, removed.map(({ value }) => value));
        return { artifactId: input.artifactId, shareId: input.shareId };
      });
    },

    async listShares(actor: Actor, value: z.input<typeof listSharesSchema>): Promise<{ items: Share[] }> {
      const input = listSharesSchema.parse(value);
      return read(async (connection) => {
        await authorize(connection, actor, 'artifacts:publish');
        await owned(connection, actor.userId, input.artifactId);
        const rows = await connection.select().from(artifactShare).where(eq(artifactShare.artifactId, input.artifactId)).orderBy(asc(artifactShare.kind), asc(artifactShare.value));
        return { items: rows.map(shareOf) };
      });
    },

    async listSharedWithMe(actor: Actor): Promise<{ items: SharedArtifactSummary[] }> {
      return read(async (connection) => {
        await authorize(connection, actor, 'artifacts:read');
        const viewer = alias(user, 'viewer');
        const owner = alias(user, 'owner');
        const rows = await connection.select({ artifactId: artifact.id, title: artifactRevision.title, ownerName: owner.name }).from(artifactShare)
          .innerJoin(viewer, and(eq(viewer.id, actor.userId), eq(viewer.emailVerified, true), eq(artifactShare.value, sql`lower(${viewer.email})`)))
          .innerJoin(artifact, eq(artifact.id, artifactShare.artifactId))
          .innerJoin(artifactPublication, eq(artifactPublication.artifactId, artifact.id))
          .innerJoin(artifactRevision, and(eq(artifactRevision.artifactId, artifact.id), eq(artifactRevision.id, artifactPublication.revisionId)))
          .innerJoin(owner, eq(owner.id, artifact.ownerId))
          .where(and(eq(artifactShare.kind, 'email'), ne(artifact.ownerId, actor.userId)))
          .orderBy(desc(artifactShare.createdAt), asc(artifact.id));
        return { items: rows.map((row) => ({ ...row, ownerName: displayName(row.ownerName), url: urlFor(row.artifactId) })) };
      });
    },

    async delete(actor: Actor, value: z.input<typeof deleteSchema>) {
      const input = deleteSchema.parse(value);
      return command(actor, 'artifacts:write', 'delete', input, deleteResultSchema, async (connection) => {
        const current = await readOwned(connection, actor.userId, input.artifactId);
        if (current.headRevisionId !== input.expectedRevisionId || (current.publication?.version ?? 0) !== input.expectedPublicationVersion) {
          throw new ArtifactError('conflict', 'Artifact changed since confirmation', { currentRevisionId: current.headRevisionId, currentPublicationVersion: current.publication?.version ?? 0 });
        }
        const named = or(sql`json_extract(${artifactCommand.result}, '$.artifactId') = ${input.artifactId}`, sql`exists (select 1 from json_each(${artifactCommand.result}, '$.results') where json_extract(value, '$.artifactId') = ${input.artifactId})`);
        const matching = and(eq(artifactCommand.ownerId, actor.userId), named);
        await connection.update(artifactCommand).set({ payloadHash: '', result: canonicalJson({ kind: 'artifact_deleted', artifactId: input.artifactId }) }).where(matching);
        const recipients = await connection.select({ value: artifactShare.value }).from(artifactShare).where(eq(artifactShare.artifactId, input.artifactId));
        const removed = await connection.delete(artifact).where(and(eq(artifact.id, input.artifactId), eq(artifact.ownerId, actor.userId))).returning({ artifactId: artifact.id });
        if (removed.length !== 1) throw new ArtifactError('not_found', 'Artifact not found');
        await revokeUnadmitted(connection, recipients.map(({ value }) => value));
        return { artifactId: input.artifactId };
      });
    },

    async move(actor: Actor, value: z.input<typeof moveSchema>): Promise<MoveResult> {
      const input = moveSchema.parse(value);
      return command(actor, 'artifacts:write', 'move', input, moveResultSchema, async (connection) => {
        const current = await owned(connection, actor.userId, input.artifactId);
        const project = input.project === undefined ? current.project : input.project === null ? null : await projectSpelling(connection, actor.userId, input.project);
        const slug = input.slug === undefined ? current.slug : input.slug;
        await claimSlug(connection, actor.userId, project, slug, current.id);
        await connection.update(artifact).set({ project, slug }).where(and(eq(artifact.id, input.artifactId), eq(artifact.ownerId, actor.userId)));
        return { artifactId: input.artifactId, project };
      });
    },

    async projects(actor: Actor): Promise<{ items: ProjectSummary[] }> {
      return read(async (connection) => {
        await authorize(connection, actor, 'artifacts:read');
        return { items: await ownedProjects(connection, actor.userId) };
      });
    },

    async list(actor: Actor, value: z.input<typeof listSchema> = {}): Promise<{ items: ArtifactSummary[]; nextCursor: string | null }> {
      const input = listSchema.parse(value);
      return read(async (connection) => {
        await authorize(connection, actor, 'artifacts:read');
        const project = input.project === undefined ? undefined : eq(artifact.project, await projectSpelling(connection, actor.userId, input.project));
        const after = input.cursor === undefined ? undefined : listAfter(input.cursor);
        const rows = await connection.select({ artifact, title: artifactRevision.title, publication: artifactPublication }).from(artifact)
          .innerJoin(artifactRevision, and(eq(artifactRevision.artifactId, artifact.id), eq(artifactRevision.id, artifact.headRevisionId)))
          .leftJoin(artifactPublication, eq(artifactPublication.artifactId, artifact.id))
          .where(and(eq(artifact.ownerId, actor.userId), project, after)).orderBy(desc(artifact.createdAt), desc(artifact.id)).limit(input.limit + 1);
        const last = rows.length > input.limit ? rows[input.limit - 1] : undefined;
        return { items: rows.slice(0, input.limit).map(summary), nextCursor: last ? listCursor(last.artifact) : null };
      });
    },

    async library(actor: Actor, value: ArtifactLibraryQuery = {}): Promise<ArtifactLibraryPage> {
      const { q, status, project, unfiled, cursor } = libraryQuerySchema.parse(value);
      const scope = unfiled ? { kind: 'unfiled' as const } : project ? { kind: 'project' as const, name: project } : { kind: 'all' as const };
      const { workspace, page } = await panel.library(actor, { q, status, cursor, scope });
      const ref = (revision: { revisionId: string; sequence: number; createdAt: Date }) => ({ ...revision, createdAt: revision.createdAt.toISOString() });
      return {
        items: page.cards.map(({ head, publication, ...card }) => ({ ...card, head: ref(head), publication: publication.state === 'unpublished' ? publication : { ...publication, revision: ref(publication.revision) } })),
        nextCursor: page.next,
        counts: page.counts,
        total: workspace.total,
        unfiled: workspace.unfiled,
        projects: workspace.projects.map(({ updatedAt, ...project }) => ({ ...project, updatedAt: updatedAt.toISOString() })),
      };
    },

    async search(actor: Actor, value: z.input<typeof searchSchema>): Promise<SearchResult> {
      const input = searchSchema.parse(value);
      const offset = Number(input.cursor ?? 0);
      return read(async (connection) => {
        await authorize(connection, actor, 'artifacts:read');
        const project = input.project === undefined ? undefined : eq(artifact.project, await projectSpelling(connection, actor.userId, input.project));
        const rank = sql<number>`bm25(${artifactSearch})`.mapWith(Number);
        const rows = await connection.select({ artifactId: artifact.id, project: artifact.project, slug: artifact.slug, title: artifactSearch.title, snippet: sql<string>`snippet(${artifactSearch}, -1, '**', '**', '…', 16)`.mapWith(String), rank }).from(artifactSearch)
          .innerJoin(artifact, eq(artifact.id, artifactSearch.artifactId))
          .where(and(sql`${artifactSearch} MATCH ${matchExpression(input.query)}`, eq(artifact.ownerId, actor.userId), project))
          .orderBy(rank, asc(artifact.id)).limit(input.limit + 1).offset(offset);
        return { items: rows.slice(0, input.limit), nextCursor: rows.length > input.limit ? String(offset + input.limit) : null };
      });
    },

    async history(actor: Actor, value: z.input<typeof historySchema>): Promise<{ items: Revision[]; nextBeforeSequence: number | null }> {
      const input = historySchema.parse(value);
      return read(async (connection) => {
        await authorize(connection, actor, 'artifacts:read');
        await owned(connection, actor.userId, input.artifactId);
        const rows = await connection.select().from(artifactRevision).where(and(eq(artifactRevision.artifactId, input.artifactId), input.beforeSequence ? lt(artifactRevision.sequence, input.beforeSequence) : undefined)).orderBy(desc(artifactRevision.sequence)).limit(input.limit + 1);
        const items = rows.slice(0, input.limit).map(revision);
        return { items, nextBeforeSequence: rows.length > input.limit ? items.at(-1)?.sequence ?? null : null };
      });
    },

    async export(actor: Actor, value: z.input<typeof exportSchema>): Promise<Archive> {
      const input = exportSchema.parse(value);
      const document = await store.read(actor, input);
      const selected = document.revision;
      const files = [...selected.snapshot.files].sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
      const fileManifest = await Promise.all(files.map(async (file) => ({ path: file.path, mediaType: file.mediaType, encoding: file.encoding, size: decodeFile(file).length, sha256: await sha256(decodeFile(file)) })));
      const { snapshot, ...revisionMetadata } = selected;
      const extension = { html: 'html', markdown: 'md', text: 'txt', design: 'json', page: 'page.html' }[snapshot.content.kind];
      // A page renders with the current design, so its export carries the page as baked today and names that design.
      const page = snapshot.content.kind === 'page';
      const manifest = { formatVersion: 1, artifactId: document.artifactId, ownerId: document.ownerId, revision: revisionMetadata, metadata: snapshot.metadata, content: { kind: snapshot.content.kind, path: `content.${extension}`, ...(snapshot.content.theme ? { theme: snapshot.content.theme } : {}), ...(snapshot.content.direction ? { direction: snapshot.content.direction } : {}) }, ...(page ? { rendered: { path: 'index.html', designVersion } } : {}), files: fileManifest };
      const archive: Zippable = {
        'artifact.json': new TextEncoder().encode(`${canonicalJson(manifest)}\n`),
        [`content.${extension}`]: new TextEncoder().encode(snapshot.content.text),
        ...(page ? { 'index.html': new TextEncoder().encode(renderPage(snapshot, { enhanced: true })) } : {}),
      };
      for (const file of files) archive[`files/${file.path}`] = decodeFile(file);
      const bytes = zipSync(archive, { level: 0, mtime: new Date(1980, 0, 1, 0, 0, 0), os: 0, attrs: 0 });
      return { filename: `${document.artifactId}-${selected.id}.zip`, mediaType: 'application/zip', base64: Buffer.from(bytes).toString('base64'), sha256: await sha256(bytes) };
    },

    async issuePublicationGrant(actor: Actor, value: z.input<typeof issueGrantSchema>): Promise<{ code: string; expiresAt: number }> {
      const input = issueGrantSchema.parse(value);
      const { code, expiresAt } = await grant(actor, input.artifactId, undefined, (_, published) => {
        if (!published) throw new ArtifactError('not_found', 'Artifact is not published');
        return published.revisionId;
      }, () => ({ state: input.state, callback }));
      return { code, expiresAt };
    },

    async consumePublicationGrant(value: z.input<typeof consumeGrantSchema>): Promise<Viewer> {
      const input = consumeGrantSchema.parse(value);
      return consume(input.code, { state: input.state, artifactId: input.artifactId, callback });
    },

    async readPublished(viewerValue: Viewer, value: z.input<typeof readByIdSchema>): Promise<ArtifactRead | SharedRead> {
      const viewer = viewerSchema.parse(viewerValue);
      const input = readByIdSchema.parse(value);
      if (viewer.artifactId !== input.artifactId || viewer.expiresAt <= Date.now()) throw new ArtifactError('forbidden', 'Publication viewer is invalid or expired');
      return viewerRead(viewer, input.revisionId, (_, published) => published && (!input.revisionId || input.revisionId === published.revisionId) ? published.revisionId : undefined);
    },

    async issuePreviewGrant(actor: Actor, value: z.input<typeof previewSchema>): Promise<PreviewGrant> {
      const input = previewSchema.parse(value);
      const { code, revisionId, expiresAt } = await grant(actor, input.artifactId, input.revisionId, (found, published) => {
        const revisionId = found.ownerId === actor.userId ? input.revisionId ?? found.headRevisionId : published?.revisionId;
        if (!revisionId || (input.revisionId && input.revisionId !== revisionId)) throw new ArtifactError('not_found', 'Revision not found');
        return revisionId;
      }, (revisionId) => ({ state: revisionId, callback: previewCallback }));
      const url = new URL(previewCallback);
      url.search = new URLSearchParams({ artifactId: input.artifactId, revisionId, code }).toString();
      return { url: url.href, revisionId, expiresAt: new Date(expiresAt).toISOString() };
    },

    async consumePreviewGrant(value: z.input<typeof consumePreviewSchema>): Promise<PreviewViewer> {
      const input = consumePreviewSchema.parse(value);
      return { ...await consume(input.code, { state: input.revisionId, artifactId: input.artifactId, callback: previewCallback }), revisionId: input.revisionId };
    },

    async readPreview(viewerValue: PreviewViewer): Promise<ArtifactRead | SharedRead> {
      const viewer = previewViewerSchema.parse(viewerValue);
      if (viewer.expiresAt <= Date.now()) throw new ArtifactError('forbidden', 'Preview viewer is invalid or expired');
      return viewerRead(viewer, viewer.revisionId, (found, published) => found.ownerId === viewer.userId || published?.revisionId === viewer.revisionId ? viewer.revisionId : undefined);
    },
  };
  return store;
}

export type ArtifactStore = ReturnType<typeof createArtifactStore>;
export type { RequestKind } from './limits.ts';
