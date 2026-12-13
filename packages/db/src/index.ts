import { createClient, type Config } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import * as schema from './schema.ts';

export async function openDatabase(config: Config) {
  const client = createClient(config);
  try {
    // Over HTTP each statement runs on its own server connection, so a SET cannot reach later statements and the server's default decides. Reading first saves a Worker's cold start an exchange; a local file keeps its connection, where the SET still takes effect.
    const enforcesForeignKeys = async () => Number((await client.execute('PRAGMA foreign_keys')).rows[0]?.foreign_keys) === 1;
    if (!await enforcesForeignKeys()) {
      await client.execute('PRAGMA foreign_keys = ON');
      if (!await enforcesForeignKeys()) throw new Error('Database must enforce foreign keys');
    }
    return { client, db: drizzle(client, { schema }) };
  } catch (error) {
    client.close();
    throw error;
  }
}

export type Database = Awaited<ReturnType<typeof openDatabase>>['db'];
