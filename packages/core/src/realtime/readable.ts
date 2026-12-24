// Cuáles de estas tareas puede leer hoy una cuenta, en un número fijo de consultas.
import { loadReadAccess } from "../auth/read-access";
import type { Tx } from "../db/client";
import { taskChannel } from "./protocol";
import { resolveChannels } from "./resolve";

export async function readableBy(
  tx: Tx,
  userId: string,
  taskIds: readonly string[],
): Promise<Set<string>> {
  const ids = [...new Set(taskIds)];
  if (ids.length === 0) return new Set();
  const resources = await resolveChannels(tx, ids.map(taskChannel));
  const access = await loadReadAccess(
    tx,
    [userId],
    [...resources.values()].map((resource) => resource.workspaceId),
  );
  return new Set(
    ids.filter((id) => {
      const resource = resources.get(taskChannel(id));
      return resource !== undefined && access.reads(userId, resource);
    }),
  );
}
