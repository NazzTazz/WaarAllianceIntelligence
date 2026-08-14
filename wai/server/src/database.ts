import { Pool } from "pg";
import type { QueryResult, QueryResultRow } from "pg";

import type { AppConfig } from "./config.ts";

export interface Database {
  query<Row extends QueryResultRow = QueryResultRow>(text: string, values?: unknown[]): Promise<QueryResult<Row>>;
  end(): Promise<void>;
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
