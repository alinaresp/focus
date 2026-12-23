// Enviar una tarea a la papelera (PRD §8.3), con `task.write`: se van con ella sus subtareas que
// no estaban ya en la papelera, todas con el mismo `deleted_at`, que es lo que luego las restaura
// juntas. Es `clock_timestamp()` leído una vez, no `now()`: dos envíos dentro de una misma
// transacción (padre e hija por separado) no deben compartir instante. Conservan columna y posición, que nadie reutiliza (TRD D47).
// Una ya en la papelera no cambia nada. Desde aquí, ningún listado la muestra (trash.hidden-everywhere).
import { and, eq, isNull, or, sql } from "drizzle-orm";
import type { Actor } from "../../auth/can";
import { tasks } from "../../db/schema/work";
import { eventActor } from "../../events/actor";
import { lockSubtasks, writableTask } from "../../work/tasks";
import { NothingChanged, writeUseCase } from "../define";

export const trashTask = writeUseCase(
  "tasks.trash",
  async (
    { tx, emit },
    input: { actor: Actor; taskId: string },
  ): Promise<{
    subtasks: number;
    /** Marca de este envío (época con microsegundos), para deshacer este y no otro; `null` si ya
     * estaba en la papelera. */
    trashedAt: string | null;
  }> => {
    const task = await writableTask(tx, input.actor, input.taskId, { allowTrashed: true });
    if (task.trashed) throw new NothingChanged({ subtasks: 0, trashedAt: null });
    await lockSubtasks(tx, task.taskId);
    // node-postgres y PGlite devuelven `rows`; el tipo genérico de Drizzle no lo sabe.
    const clock = (await tx.execute(sql`
      SELECT now::text AS at, extract(epoch FROM now)::text AS mark FROM clock_timestamp() AS now`)) as unknown as {
      rows: [{ at: string; mark: string }];
    };
    const { at, mark } = clock.rows[0];
    const trashed = await tx
      .update(tasks)
      .set({ deletedAt: sql`${at}::timestamptz` })
      .where(
        and(
          or(eq(tasks.id, task.taskId), eq(tasks.parentId, task.taskId)),
          isNull(tasks.deletedAt),
        ),
      )
      .returning({ id: tasks.id });
    const subtasks = trashed.length - 1;
    await emit({
      type: "task.trashed",
      workspaceId: task.workspaceId,
      projectId: task.projectId,
      boardId: task.boardId,
      taskId: task.taskId,
      actor: eventActor(input.actor),
      payload: { title: task.title, subtasks },
    });
    return { subtasks, trashedAt: mark };
  },
);
