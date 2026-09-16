import { Pool } from "pg";
import type { QueryResult, QueryResultRow } from "pg";

import type { AppConfig } from "./config.ts";
import type { Queryable } from "./auth.ts";

export interface DatabaseClient extends Queryable {
  release(): void;
}

export interface Database {
  query<Row extends QueryResultRow = QueryResultRow>(text: string, values?: unknown[]): Promise<QueryResult<Row>>;
  end(): Promise<void>;
  connect?(): Promise<DatabaseClient>;
}

export async function transaction<T>(database: Database, operation: (database: Database) => Promise<T>): Promise<T> {
  if (!database.connect) throw new Error("Transactional PostgreSQL connection required");
  const client = await database.connect();
  // Handlers may use Promise.all, but a transaction has one wire connection.
  let tail = Promise.resolve();
  const scoped: Database = {
    query<Row extends QueryResultRow>(sql: string, values?: unknown[]): Promise<QueryResult<Row>> {
      const result = tail.then(() => client.query<Row>(sql, values));
      tail = result.then(() => {}, () => {});
      return result;
    },
    end: async () => {}
  };
  try {
    await client.query("begin");
    await client.query("set local statement_timeout = '15s'");
    await client.query("set local lock_timeout = '5s'");
    const result = await operation(scoped);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

export function createDatabasePool(config: AppConfig): Pool {
  return new Pool({
    connectionString: config.databaseUrl,
    application_name: "wai-api",
    max: config.poolMax,
    connectionTimeoutMillis: config.databaseConnectTimeoutMs,
    idleTimeoutMillis: 30_000
  });
}
