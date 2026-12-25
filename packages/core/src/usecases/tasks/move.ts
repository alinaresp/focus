// Mover una tarea dentro de su tablero (PRD §8.2): a otra columna o a otro hueco de la misma, con
// `task.write`. Solo se escribe su fila: la posición nueva queda entre sus vecinas
// (fractional-indexing), elegida con la columna destino bloqueada para que dos que sueltan en el
// mismo hueco no repitan clave (race.concurrent-moves-same-slot). Se leen solo las dos vecinas, no
// la columna entera. Una columna de otro tablero, o una tarjeta de referencia que no está en la
// columna destino o que el actor no puede leer, no existe (idor.move-to-column-of-other-board).
// Una subtarea solo cambia de columna: su orden es entre sus hermanas, y no toma el turno.
import { and, asc, desc, eq, gt, isNull, ne, type SQL } from "drizzle-orm";
import { generateKeyBetween } from "fractional-indexing";
import { type Actor, authorize } from "../../auth/can";
import type { Tx } from "../../db/client";
import { tasks } from "../../db/schema/work";
import { Invalid, NotFound } from "../../errors";
import { eventActor } from "../../events/actor";
import { columnIn } from "../../work/columns";
import { resolveProject } from "../../work/resolve";
import { lockColumnPositions, resolveTask, writableTask } from "../../work/tasks";
import { NothingChanged, writeUseCase } from "../define";

/**
 * La posición de la primera o la última tarjeta de la columna (sin `self`) que cumple `where`.
 * Cuenta también las de la papelera: conservan su posición, y una clave nueva no debe repetirla
 * (al restaurarlas vuelven a su sitio).
 */
async function edgeCard(
  tx: Tx,
  columnId: string,
  self: string,
  order: "first" | "last",
  where?: SQL,
): Promise<string | null> {
  const [row] = await tx
    .select({ position: tasks.position })
    .from(tasks)
    .where(and(eq(tasks.columnId, columnId), isNull(tasks.parentId), ne(tasks.id, self), where))
    .orderBy(order === "first" ? asc(tasks.position) : desc(tasks.position))
    .limit(1);
  return row?.position ?? null;
}

export const moveTask = writeUseCase(
  "tasks.move",
  async (
    { tx, emit },
    input: {
      actor: Actor;
      taskId: string;
      columnId: string;
      /** Tarjeta tras la que queda; `null`, la primera; sin indicar, la última; `"next"`, la que tiene
       * ahora debajo en su columna, para quien no sabe cuál es (un tablero que no se enseña entero). */
      afterTaskId?: string | null;
    },
  ): Promise<{ columnId: string; position: string }> => {
    const task = await writableTask(tx, input.actor, input.taskId);
    const column = await columnIn(tx, task.boardId, input.columnId);
    if (column === undefined) throw new NotFound("column");

    let position = task.position;
    if (task.parentTaskId !== null) {
      if (input.afterTaskId !== undefined) throw new Invalid("subtask_order", ["afterTaskId"]);
      if (column.id === task.columnId) throw new NothingChanged({ columnId: column.id, position });
    } else {
      if (input.afterTaskId === "next" && column.id !== task.columnId) {
        throw new Invalid("next_elsewhere", ["columnId"]);
      }
      // Que haya otra debajo ya dice algo del tablero: quien no lo lee entero no lo sabe por aquí.
      if (input.afterTaskId === "next") {
        await authorize(tx, input.actor, "project.read", await resolveProject(tx, task.projectId));
      }
      await lockColumnPositions(tx, column.id);
      let before: string | null;
      let next: string | null;
      if (input.afterTaskId === undefined) {
        before = await edgeCard(tx, column.id, task.taskId, "last");
        next = null;
      } else if (input.afterTaskId === null) {
        before = null;
        next = await edgeCard(tx, column.id, task.taskId, "first");
      } else if (input.afterTaskId === "next") {
        // Las de la papelera no se ven: bajar un sitio es pasar a la siguiente que sí.
        const below = and(gt(tasks.position, task.position), isNull(tasks.deletedAt));
        before = await edgeCard(tx, column.id, task.taskId, "first", below);
        if (before === null) throw new NothingChanged({ columnId: column.id, position });
        next = await edgeCard(tx, column.id, task.taskId, "first", gt(tasks.position, before));
      } else {
        const after = await resolveTask(tx, input.afterTaskId, undefined, input.actor);
        // Una tarjeta que no puede leer no existe para él, esté donde esté.
        await authorize(tx, input.actor, "task.read", after);
        const visible =
          after.taskId !== task.taskId &&
          after.columnId === column.id &&
          after.parentTaskId === null &&
          !after.trashed;
        if (!visible) throw new NotFound("task");
        before = after.position;
        next = await edgeCard(tx, column.id, task.taskId, "first", gt(tasks.position, before));
      }
      // Ya está en ese hueco: nada que escribir.
      const inPlace =
        column.id === task.columnId &&
        (before === null || before < task.position) &&
        (next === null || task.position < next);
      if (inPlace) throw new NothingChanged({ columnId: column.id, position });
      position = generateKeyBetween(before, next);
    }
    await tx.update(tasks).set({ columnId: column.id, position }).where(eq(tasks.id, task.taskId));
    await emit({
      type: "task.moved",
      workspaceId: task.workspaceId,
      projectId: task.projectId,
      boardId: task.boardId,
      taskId: task.taskId,
      actor: eventActor(input.actor),
      payload: { title: task.title, fromColumnId: task.columnId, toColumnId: column.id, position },
    });
    return { columnId: column.id, position };
  },
);
