import { and, count, eq, gt, isNotNull, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { ownerScopes, type AccessPolicy } from '@artifacts/config';
import { createAdmission } from '@artifacts/db/admission';
import type { Database } from '@artifacts/db';
import { artifact, artifactCommand, session, user } from '@artifacts/db/schema';
import { ArtifactError, type Actor, type ProjectSummary } from '@yargote/artifacts-contracts';
import { canonicalJson, sha256 } from '@yargote/artifacts-contracts/serialization';
import { projectKey, type PanelMoveInput, type PanelMoveResult } from './panel/model.ts';

export type Connection = Pick<Database, 'select' | 'insert' | 'update' | 'delete'>;
const deletedReceiptSchema = z.strictObject({ kind: z.literal('artifact_deleted'), artifactId: z.string().min(1).max(128) });

export const projectOrder = (left: string, right: string) => left.localeCompare(right, 'en') || (left < right ? -1 : 1);

function hasCode(error: unknown, pattern: RegExp): boolean {
  if (!(error instanceof Error)) return false;
  return ('code' in error && typeof error.code === 'string' && pattern.test(error.code)) || hasCode(error.cause, pattern);
}
export const isBusy = (error: unknown) => hasCode(error, /SQLITE_BUSY|SQLITE_LOCKED/);
export const isConstraint = (error: unknown) => hasCode(error, /^SQLITE_CONSTRAINT/);

export async function retryBusy<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await run(); }
    catch (error) {
      if (attempt >= 5 || !isBusy(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 10 * 2 ** attempt));
    }
  }
}

export const writeTransaction = <T>(db: Database, work: (connection: Connection) => Promise<T>): Promise<T> => retryBusy(() => db.transaction(work));

export function createAccess(db: Database, options: { publishOrigin: string; access: AccessPolicy }) {
  const admission = createAdmission(db, options.access);
  const origin = new URL(options.publishOrigin).origin;

  const liveSessionRow = (connection: Connection, userId: string, sessionId: string) => connection.select().from(session).where(and(eq(session.id, sessionId), eq(session.userId, userId), gt(session.expiresAt, new Date()))).limit(1);

  const accountRow = (connection: Connection, userId: string) => connection.select({ email: user.email }).from(user).where(eq(user.id, userId)).limit(1);
  // The two reads of a live session as statements, so a caller can send them in its own batch and check them with admitted.
  const sessionReads = (userId: string, sessionId: string) => [liveSessionRow(db, userId, sessionId), accountRow(db, userId)] as const;
  async function admitted(found: typeof session.$inferSelect | undefined, account: { email: string } | undefined, scope?: string) {
    const role = account && await admission.email(account.email);
    if (!found || !role) throw new ArtifactError('forbidden', 'A live owner session is required');
    // The panel acts with every scope and an older token can carry the owner scopes, so consent alone does not keep a guest read-only.
    if (role === 'guest' && scope && ownerScopes.includes(scope)) throw new ArtifactError('forbidden', `The ${scope} scope is reserved for the owner`, { requiredScope: scope });
    return found;
  }

  function requireScope(actor: Actor, scope: string) {
    if (!actor.scopes.includes(scope)) throw new ArtifactError('forbidden', `The ${scope} scope is required`, { requiredScope: scope });
  }

  async function authorize(connection: Connection, actor: Actor, scope: string) {
    requireScope(actor, scope);
    const [found] = await liveSessionRow(connection, actor.userId, actor.sessionId);
    const [account] = await accountRow(connection, actor.userId);
    return admitted(found, account, scope);
  }

  async function ownedProjects(connection: Connection, ownerId: string): Promise<ProjectSummary[]> {
    const rows = await connection.select({ name: sql<string>`${artifact.project}`, artifactCount: count() }).from(artifact).where(and(eq(artifact.ownerId, ownerId), isNotNull(artifact.project))).groupBy(artifact.project);
    return rows.sort((left, right) => projectOrder(left.name, right.name));
  }

  async function projectSpelling(connection: Connection, ownerId: string, name: string): Promise<string> {
    const key = projectKey(name);
    return (await ownedProjects(connection, ownerId)).find((project) => projectKey(project.name) === key)?.name ?? name;
  }

  async function bySlug(connection: Connection, ownerId: string, project: string | null, slug: string) {
    const [found] = await connection.select().from(artifact).where(and(eq(artifact.ownerId, ownerId), project === null ? isNull(artifact.project) : eq(artifact.project, project), eq(artifact.slug, slug))).limit(1);
    return found;
  }

  async function claimSlug(connection: Connection, ownerId: string, project: string | null, slug: string | null, artifactId?: string) {
    if (slug === null) return;
    const found = await bySlug(connection, ownerId, project, slug);
    if (found && found.id !== artifactId) throw new ArtifactError('slug_conflict', 'The slug already names an artifact in this project', { slug, project, artifactId: found.id });
  }

  const transaction = <T>(work: (connection: Connection) => Promise<T>) => writeTransaction(db, work);
  // libSQL opens every transaction with BEGIN IMMEDIATE, so a read inside one would wait for the database write lock.
  const read = <T>(work: (connection: Connection) => Promise<T>) => work(db);

  async function replay<T>(connection: Connection, ownerId: string, requestId: string, payloadHash: string, output: z.ZodType<T>): Promise<{ result: T } | undefined> {
    const [receipt] = await connection.select().from(artifactCommand).where(and(eq(artifactCommand.ownerId, ownerId), eq(artifactCommand.requestId, requestId))).limit(1);
    if (!receipt) return undefined;
    const result: unknown = JSON.parse(receipt.result);
    if (deletedReceiptSchema.safeParse(result).success) throw new ArtifactError('not_found', 'Artifact deleted');
    if (receipt.payloadHash !== payloadHash) throw new ArtifactError('request_conflict', 'Request ID already used with different arguments');
    return { result: output.parse(result) };
  }

  async function receipt<T>(actor: Actor, scope: string, kind: string, input: { requestId: string }, output: z.ZodType<T>, work: (connection: Connection) => Promise<T>): Promise<{ result: T; fresh: boolean }> {
    const payloadHash = await sha256(canonicalJson({ kind, input }));
    return transaction(async (connection) => {
      await authorize(connection, actor, scope);
      const stored = await replay(connection, actor.userId, input.requestId, payloadHash, output);
      if (stored) return { result: stored.result, fresh: false };
      const result = await work(connection);
      await connection.insert(artifactCommand).values({ ownerId: actor.userId, requestId: input.requestId, payloadHash, result: canonicalJson(result), createdAt: new Date() });
      return { result, fresh: true };
    });
  }

  function command<T extends { artifactId: string }>(actor: Actor, scope: string, kind: string, input: { requestId: string }, output: z.ZodType<T>, work: (connection: Connection) => Promise<T>): Promise<T> {
    return receipt(actor, scope, kind, input, output, work).then(({ result }) => result);
  }

  function panelMove(actor: Actor, input: PanelMoveInput, output: z.ZodType<PanelMoveResult>, work: (connection: Connection) => Promise<PanelMoveResult>): Promise<PanelMoveResult> {
    return receipt(actor, 'artifacts:write', 'panel_move', input, output, work).then(({ result }) => result);
  }

  return { transaction, read, authorize, requireScope, sessionReads, admitted, command, receipt, replay, panelMove, projectSpelling, ownedProjects, bySlug, claimSlug, callback: `${origin}/callback`, previewCallback: `${origin}/preview`, publicationUrl: (artifactId: string) => `${origin}/a/${encodeURIComponent(artifactId)}` };
}
