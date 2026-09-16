import type { QueryResultRow } from "pg";
import type { Database } from "./database.ts";
import { AppError } from "./errors.ts";

interface DecisionRow extends QueryResultRow {
  player_blocked: boolean;
  player_message: string | null;
  alliance_blocked: boolean;
  alliance_message: string | null;
  account_default: string;
  alliance_default: string;
}

export async function assertAdmission(
  database: Database,
  botId: number,
  identity: { playerId: number; allianceId: number | null }
): Promise<void> {
  const result = await database.query<DecisionRow>(
    `select coalesce(p.blocked,false) as player_blocked,p.message_override as player_message,
            coalesce(a.blocked,false) as alliance_blocked,a.message_override as alliance_message,
            pm.body as account_default,am.body as alliance_default
       from wai_internal.admin_messages pm
       join wai_internal.admin_messages am on am.key='alliance_denied'
       left join wai_internal.admin_player_access p on p.player_id=$1
       left join wai_internal.admin_alliance_access a on a.alliance_id=$2
      where pm.key='account_blocked'`,
    [identity.playerId, identity.allianceId]
  );
  const row = result.rows[0];
  if (!row) throw new Error("Administration policy is not initialized");
  if (identity.playerId === botId || row.player_blocked) {
    throw new AppError(403, "activation_account_blocked", row.player_message ?? row.account_default);
  }
  if (identity.allianceId !== null && row.alliance_blocked) {
    throw new AppError(403, "activation_alliance_denied", row.alliance_message ?? row.alliance_default);
  }
}
