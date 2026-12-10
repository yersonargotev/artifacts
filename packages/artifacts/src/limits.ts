import { eq, sql } from 'drizzle-orm';
import type { Database } from '@artifacts/db';
import { artifact, artifactRevision, verification } from '@artifacts/db/schema';
import { ArtifactError, type Actor } from '@yargote/artifacts-contracts';
import { retryBusy, type Connection } from './access.ts';

export const storageQuotaBytes = 268_435_456;
export const rateWindowSeconds = 60;
export const rateLimits = { request: 120, write: 30 } as const;
export type RequestKind = 'read' | 'write';

const storedBytes = (connection: Connection, ownerId: string) => connection.select({ bytes: sql<number>`coalesce(sum(${artifactRevision.bytes}), 0)` }).from(artifactRevision).innerJoin(artifact, eq(artifact.id, artifactRevision.artifactId)).where(eq(artifact.ownerId, ownerId));

export async function requireStorage(connection: Connection, ownerId: string, requested: number) {
  const [usage] = await storedBytes(connection, ownerId);
  if (usage!.bytes + requested > storageQuotaBytes) throw new ArtifactError('storage_quota', 'Storage quota exceeded', { used: usage!.bytes, requested, limit: storageQuotaBytes });
}

// A write batch cannot branch on a row count, so usage past the quota after the batch's inserts fails a NOT NULL constraint and the store plans again.
export const storageGuard = (ownerId: string) => ({
  sql: 'insert into artifact_command (owner_id) select null where (select coalesce(sum(r.bytes), 0) from artifact_revision r join artifact a on a.id = r.artifact_id where a.owner_id = ?) > ?',
  args: [ownerId, storageQuotaBytes],
});

// Each counter lives in the verification table, as the auth Worker's limits do. A window starts at a request after the last one ended, and expires_at marks its end.
export function createThrottle(db: Database) {
  const counter = (key: string, limit: number, now: number) => {
    const end = now + rateWindowSeconds * 1000;
    const expired = sql`${verification.expiresAt} <= ${now}`;
    return db.insert(verification).values({ id: key, identifier: key, value: '1', createdAt: new Date(now), updatedAt: new Date(now), expiresAt: new Date(end) })
      .onConflictDoUpdate({
        target: verification.id,
        set: { value: sql`case when ${expired} then '1' else cast(cast(${verification.value} as integer) + 1 as text) end`, expiresAt: sql`case when ${expired} then ${end} else ${verification.expiresAt} end`, updatedAt: new Date(now) },
        setWhere: sql`${expired} or cast(${verification.value} as integer) < ${limit}`,
      }).returning({ id: verification.id });
  };
  // Every request counts against the request limit, and a write also counts against the write limit, in one round trip.
  return async (actor: Actor, kind: RequestKind) => {
    const now = Date.now();
    const limits = Object.entries(rateLimits).filter(([name]) => kind === 'write' || name === 'request').map(([name, limit]) => ({ name, limit, key: `artifacts:api-rate:${name}:${actor.userId}` }));
    const [first, ...rest] = limits.map(({ key, limit }) => counter(key, limit, now));
    const counted = await retryBusy(() => db.batch([first!, ...rest]));
    const refused = limits.find((_, index) => !counted[index]?.length);
    if (!refused) return;
    const [window] = await db.select({ expiresAt: verification.expiresAt }).from(verification).where(eq(verification.id, refused.key));
    const retryAfter = Math.max(1, Math.ceil(((window?.expiresAt.getTime() ?? now) - now) / 1000));
    throw new ArtifactError('rate_limited', 'Too many requests', { limit: refused.limit, kind: refused.name, windowSeconds: rateWindowSeconds, retryAfter });
  };
}
