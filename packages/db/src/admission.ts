import { and, eq } from 'drizzle-orm';
import type { AccessPolicy } from '@artifacts/config';
import type { Database } from './index.ts';
import { artifactShare, user } from './schema.ts';

type Connection = Pick<Database, 'select'>;
export type Role = 'owner' | 'guest';

export function createAdmission(db: Database, policy: AccessPolicy) {
  async function email(value: string, connection: Connection = db): Promise<Role | undefined> {
    const address = value.trim().toLowerCase();
    if (address === policy.ownerEmail) return 'owner';
    if (!policy.allowGuests) return undefined;
    const shared = await connection.select({ id: artifactShare.id }).from(artifactShare)
      .where(and(eq(artifactShare.kind, 'email'), eq(artifactShare.value, address))).limit(1);
    return shared.length ? 'guest' : undefined;
  }
  return {
    email,
    async user(userId: string, connection: Connection = db): Promise<Role | undefined> {
      const found = await connection.select({ email: user.email }).from(user).where(eq(user.id, userId)).get();
      return found ? email(found.email, connection) : undefined;
    },
  };
}
