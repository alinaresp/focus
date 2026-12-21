// Hasta F1 no existen `projects` ni `tasks` y la vista `grant_targets` está vacía. Los tests la
// apuntan a una tabla propia con los recursos que necesitan, cada uno en su workspace.
import { sql } from "drizzle-orm";
import type { GrantResourceType } from "../src/auth/roles";
import type { Db } from "../src/db/client";

export async function addGrantTargets(
  db: Db,
  rows: readonly { resourceType: GrantResourceType; resourceId: string; workspaceId: string }[],
): Promise<void> {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS test_grant_targets (
    resource_type text NOT NULL, resource_id uuid PRIMARY KEY, workspace_id uuid NOT NULL)`);
  await db.execute(sql`CREATE OR REPLACE VIEW grant_targets AS
    SELECT resource_type, resource_id, workspace_id FROM test_grant_targets`);
  for (const row of rows) {
    await db.execute(sql`INSERT INTO test_grant_targets VALUES
      (${row.resourceType}, ${row.resourceId}, ${row.workspaceId}) ON CONFLICT DO NOTHING`);
  }
}
