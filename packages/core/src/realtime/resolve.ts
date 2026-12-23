// El recurso de cada canal, de sus filas de hoy (TRD §6 y §8), en una consulta por tipo. Un tablero se
// lee como su proyecto. Un canal cuyo recurso ya no existe no aparece en el resultado.
import { eq } from "drizzle-orm";
import type { ReadableResource } from "../auth/read-access";
import type { Tx } from "../db/client";
import { inUuids } from "../db/in-uuids";
import { boards, projects, tasks } from "../db/schema/work";
import { boardChannel, parseChannel, projectChannel, taskChannel, wsChannel } from "./protocol";

export async function resolveChannels(
  tx: Tx,
  names: readonly string[],
): Promise<Map<string, ReadableResource>> {
  const found = new Map<string, ReadableResource>();
  const ids = { project: new Set<string>(), board: new Set<string>(), task: new Set<string>() };
  for (const name of names) {
    const channel = parseChannel(name);
    if (channel === null || channel.kind === "user") continue;
    // La membresía lo decide todo: sin workspace no queda ninguna.
    if (channel.kind === "ws") {
      found.set(wsChannel(channel.id), { kind: "workspace", workspaceId: channel.id });
    } else ids[channel.kind].add(channel.id);
  }
  if (ids.project.size > 0) {
    const rows = await tx
      .select({ projectId: projects.id, workspaceId: projects.workspaceId })
      .from(projects)
      .where(inUuids(projects.id, ids.project));
    for (const row of rows) found.set(projectChannel(row.projectId), { kind: "project", ...row });
  }
  if (ids.board.size > 0) {
    const rows = await tx
      .select({ id: boards.id, projectId: boards.projectId, workspaceId: boards.workspaceId })
      .from(boards)
      .where(inUuids(boards.id, ids.board));
    for (const { id, ...row } of rows) found.set(boardChannel(id), { kind: "project", ...row });
  }
  if (ids.task.size > 0) {
    const rows = await tx
      .select({
        taskId: tasks.id,
        parentTaskId: tasks.parentId,
        projectId: boards.projectId,
        workspaceId: tasks.workspaceId,
      })
      .from(tasks)
      .innerJoin(boards, eq(boards.id, tasks.boardId))
      .where(inUuids(tasks.id, ids.task));
    for (const row of rows) found.set(taskChannel(row.taskId), { kind: "task", ...row });
  }
  return found;
}
