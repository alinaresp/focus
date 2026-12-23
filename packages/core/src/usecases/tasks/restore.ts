// Restaurar una tarea de la papelera (PRD §8.3), con `task.write`: vuelve con las subtareas que se
// fueron con ella (mismo `deleted_at`); las que ya estaban en la papelera antes, siguen allí. Vuelve
// a su columna y su posición, que nadie ha reutilizado (TRD D47); si la columna ya no existe, a la
// primera del tablero (al final, si es una tarjeta), y las subtareas que vuelven con ella sin
// columna, a la suya. Una subtarea cuyo
// padre sigue en la papelera no vuelve sola. Una tarea fuera de la papelera no cambia nada.
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { generateKeyBetween } from "fractional-indexing";
import type { Actor } from "../../auth/can";
import { columns, tasks } from "../../db/schema/work";
import { Conflict } from "../../errors";
import { eventActor } from "../../events/actor";
import { lockColumnPositions, lockSubtasks, resolveTask, writableTask } from "../../work/tasks";
import { NothingChanged, writeUseCase } from "../define";

export const restoreTask = writeUseCase(
  "tasks.restore",
  async (
    { tx, emit },
    input: {
      actor: Actor;
      taskId: string;
      /** Lo que devolvió `trashTask`: solo deshace ese envío, no uno posterior de otra persona. */
      trashedAt?: string;
    },
  ): Promise<{ columnId: string; subtasks: number }> => {
    const task = await writableTask(tx, input.actor, input.taskId, { allowTrashed: true });
    if (!task.trashed) {
      throw new NothingChanged({ columnId: task.columnId!, subtasks: 0 });
    }
    if (input.trashedAt !== undefined) {
      const [now] = await tx
        .select({ mark: sql<string>`extract(epoch FROM ${tasks.deletedAt})::text` })
        .from(tasks)
        .where(eq(tasks.id, task.taskId));
      if (now?.mark !== input.trashedAt) throw new Conflict("trashed_again");
    }
    if (task.parentTaskId !== null) {
      const parent = await resolveTask(tx, task.parentTaskId);
      if (parent.trashed) throw new Conflict("parent_trashed");
    }
    await lockSubtasks(tx, task.taskId);

    let columnId = task.columnId;
    let position = task.position;
    if (columnId === null) {
      // Su columna ya no existe: a la primera del tablero (PRD §8.3), también una subtarea sola.
      {
        const [first] = await tx
          .select({ id: columns.id })
          .from(columns)
          .where(eq(columns.boardId, task.boardId))
          .orderBy(asc(columns.position))
          .limit(1);
        // Un tablero siempre tiene al menos una columna (Conflict('last_column') al borrarla).
        columnId = first!.id;
      }
      if (task.parentTaskId === null) {
        await lockColumnPositions(tx, columnId);
        const [last] = await tx
          .select({ position: tasks.position })
          .from(tasks)
          .where(and(eq(tasks.columnId, columnId), isNull(tasks.parentId)))
          .orderBy(desc(tasks.position))
          .limit(1);
        position = generateKeyBetween(last?.position ?? null, null);
      }
    }
    // Primero las que se fueron con ella (su `deleted_at` es el del padre, que aún lo tiene); las
    // que quedaron sin columna, a la suya. Después, ella.
    const back = await tx
      .update(tasks)
      .set({ deletedAt: null, columnId: sql`coalesce(${tasks.columnId}, ${columnId}::uuid)` })
      .where(
        and(
          eq(tasks.parentId, task.taskId),
          sql`${tasks.deletedAt} = (SELECT deleted_at FROM tasks WHERE id = ${task.taskId})`,
        ),
      )
      .returning({ id: tasks.id });
    await tx
      .update(tasks)
      .set({ deletedAt: null, columnId, position })
      .where(eq(tasks.id, task.taskId));
    await emit({
      type: "task.restored",
      workspaceId: task.workspaceId,
      projectId: task.projectId,
      boardId: task.boardId,
      taskId: task.taskId,
      actor: eventActor(input.actor),
      payload: { title: task.title, columnId: columnId!, position, subtasks: back.length },
    });
    return { columnId: columnId!, subtasks: back.length };
  },
);
