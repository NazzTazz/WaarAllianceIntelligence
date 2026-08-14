import { createHash } from "node:crypto";

import type { QueryResult, QueryResultRow } from "pg";

import { ForbiddenScopeError, UnauthorizedError } from "./errors.ts";

export interface Queryable {
  query<Row extends QueryResultRow = QueryResultRow>(text: string, values?: unknown[]): Promise<QueryResult<Row>>;
}

export interface CredentialScope {
  readonly tokenHash: string;
  readonly sourcePlayerId: number;
  readonly allianceKey: string;
}

interface ScopeRow extends QueryResultRow {
  source_player_id: string;
  alliance_key: string;
}

export function extractBearerToken(authorization: string | undefined): string | null {
  const match = authorization?.match(/^Bearer[ \t]+([^\s]+)$/i);
  const token = match?.[1];
  return token && token.length <= 256 ? token : null;
}

export function hashBearerToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export async function resolveCredentialToken(
  database: Queryable,
  authorization: string | undefined
): Promise<string> {
  const token = extractBearerToken(authorization);
  if (!token) throw new UnauthorizedError();
  const tokenHash = hashBearerToken(token);
  const credential = await database.query(
    "select 1 from public.ingestion_credentials where token_hash = $1 and active",
    [tokenHash]
  );
  if (credential.rowCount !== 1) throw new UnauthorizedError();
  return tokenHash;
}

export async function requireCredentialScope(
  database: Queryable,
  tokenHash: string,
  sourcePlayerId: number,
  allianceKey: string
): Promise<CredentialScope> {
  if (!validPlayerId(sourcePlayerId) || !allianceKey.trim()) throw new ForbiddenScopeError();

  const scope = await database.query<ScopeRow>(
    `select source_player_id::text, alliance_key
       from public.ingestion_credential_scopes
      where token_hash = $1
        and source_player_id = $2
        and alliance_key = $3
        and active`,
    [tokenHash, sourcePlayerId, allianceKey]
  );
  if (scope.rowCount !== 1 || !scope.rows[0]) throw new ForbiddenScopeError();
  return {
    tokenHash,
    sourcePlayerId: Number(scope.rows[0].source_player_id),
    allianceKey: scope.rows[0].alliance_key
  };
}

function validPlayerId(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

export async function resolveCredentialScope(
  database: Queryable,
  authorization: string | undefined,
  sourcePlayerId: number,
  allianceKey: string
): Promise<CredentialScope> {
  const tokenHash = await resolveCredentialToken(database, authorization);
  return await requireCredentialScope(database, tokenHash, sourcePlayerId, allianceKey);
}
