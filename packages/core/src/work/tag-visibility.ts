// Qué tags ve un actor (TRD D43, D46): quien ve el workspace entero (owner, admin, member) ve todos;
// un guest solo los que lleva alguna tarea que puede leer. Un tag que no ve no existe para él, ni al
// añadirlo ni al quitarlo. La misma regla, en una consulta, para la lista que se ofrece al editar
// una tarea y para comprobar el elegido.
import { and, asc, eq, exists, isNull, type SQL, sql } from "drizzle-orm";
import { type Actor, can } from "../auth/can";
import type { Tx } from "../db/client";
import { boards, tags, tasks, taskTags } from "../db/schema/work";
import { guestGrantReaches } from "./tasks";

export async function visibleTags(
  tx: Tx,
  actor: Actor,
  workspaceId: string,
  only?: SQL,
): Promise<{ tagId: string; name: string }[]> {
  let reach: SQL | undefined;
  if (!(await can(tx, actor, "workspace.subscribe", { kind: "workspace", workspaceId }))) {
    if (actor.via === "system") return [];
    // Un token sin `read` no lee ninguna tarea, y por tanto ningún tag.
    if (actor.via === "token" && !actor.scopes.includes("read")) return [];
    // Una tarea en la papelera no cuenta: no aparece en ningún sitio (trash.hidden-everywhere).
    reach = exists(
      tx
        .select({ one: sql`1` })
        .from(taskTags)
        .innerJoin(tasks, eq(tasks.id, taskTags.taskId))
        .innerJoin(boards, eq(boards.id, tasks.boardId))
        .where(
          and(
            eq(taskTags.tagId, tags.id),
            isNull(tasks.deletedAt),
            guestGrantReaches(actor.userId),
          ),
        ),
    );
  }
  return tx
    .select({ tagId: tags.id, name: tags.name })
    .from(tags)
    .where(and(eq(tags.workspaceId, workspaceId), only, reach))
    .orderBy(asc(sql`lower(${tags.name})`));
}

export async function tagVisibleTo(
  tx: Tx,
  actor: Actor,
  tag: { id: string; workspaceId: string },
): Promise<boolean> {
  return (await visibleTags(tx, actor, tag.workspaceId, eq(tags.id, tag.id))).length > 0;
}
