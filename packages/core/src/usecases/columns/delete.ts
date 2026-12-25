// Borrar una columna (PRD §6.4, FLUJO §7): owner y admin. Si tiene tareas fuera de la papelera, exige
// una columna destino del mismo tablero y las pasa al final de ella en su orden; cada traslado lo
// registra el sistema (`task.moved` con actor `system`), porque es consecuencia del borrado y no una
// decisión sobre cada tarea. Las de la papelera se quedan sin columna (`ON DELETE SET NULL`) y al
// restaurarlas van a la primera. La última columna no se borra: un tablero sin columnas no admite
// tareas.
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { generateNKeysBetween } from "fractional-indexing";
import type { Actor } from "../../auth/can";
import { columns, tasks } from "../../db/schema/work";
import { Conflict, Invalid, NotFound } from "../../errors";
import { eventActor } from "../../events/actor";
import { columnIn, columnsOf, manageColumn } from "../../work/columns";
import { writeUseCase } from "../define";

export const deleteColumn = writeUseCase(
  "columns.delete",
  async (
    { tx, emit, emitAll },
    input: { actor: Actor; columnId: string; targetColumnId?: string | null },
  ): Promise<{ movedTasks: number }> => {
    const { scope, column } = await manageColumn(tx, input.actor, input.columnId);
    if ((await columnsOf(tx, scope.boardId)).length === 1) throw new Conflict("last_column");
    // El tablero bloqueado detiene a quien crea o mueve tareas por los casos de uso. Bloquear además
    // la columna espera a cualquier escritura ya en curso que apunte a ella (su clave foránea la
    // tiene en `FOR KEY SHARE`): sus tareas se ven abajo y se trasladan, en vez de quedarse sin
    // columna fuera de la papelera, y una que llegue después falla por la clave foránea.
    await tx
      .select({ id: columns.id })
      .from(columns)
      .where(eq(columns.id, column.id))
      .for("update");
    const inside = await tx
      .select({
        id: tasks.id,
        parentId: tasks.parentId,
        position: tasks.position,
      })
      .from(tasks)
      .where(and(eq(tasks.columnId, column.id), isNull(tasks.deletedAt)))
      .orderBy(asc(tasks.position), asc(tasks.id));

    const targetId = input.targetColumnId ?? null;
    let target: { id: string } | undefined;
    if (targetId !== null) {
      target = await columnIn(tx, scope.boardId, targetId);
      if (target === undefined) throw new NotFound("column");
      // Se comparan los ids resueltos: el mismo UUID en mayúsculas es la misma columna.
      if (target.id === column.id) throw new Invalid("target_self", ["targetColumnId"]);
    }
    if (inside.length > 0 && target === undefined) throw new Conflict("column_not_empty");

    if (target !== undefined && inside.length > 0) {
      // Las tarjetas van tras la última del destino (contando las de la papelera que aún la
      // conservan). Una subtarea se ordena entre sus hermanas, no en la columna: conserva su
      // posición.
      const cards = inside.filter((task) => task.parentId === null);
      const [last] = await tx
        .select({ position: tasks.position })
        .from(tasks)
        .where(and(eq(tasks.columnId, target.id), isNull(tasks.parentId)))
        .orderBy(desc(tasks.position))
        .limit(1);
      const keys = generateNKeysBetween(last?.position ?? null, null, cards.length);
      const positions = new Map(cards.map((task, i) => [task.id, keys[i]!]));
      const places = inside.map(({ id, position }) => ({
        id,
        position: positions.get(id) ?? position,
      }));
      // Todas de una vez: con una consulta por tarea, una columna larga tenía el tablero bloqueado
      // varios segundos.
      const written = await tx
        .update(tasks)
        .set({ columnId: target.id, position: sql`place.position` })
        .from(
          sql`jsonb_to_recordset(${JSON.stringify(places)}::jsonb) AS place(id uuid, position text)`,
        )
        .where(eq(tasks.id, sql`place.id`))
        .returning({ id: tasks.id, title: tasks.title });
      // El título de la fila recién escrita: una edición que confirmó mientras se esperaba el
      // bloqueo de la tarea ya está en ella.
      const titles = new Map(written.map(({ id, title }) => [id, title]));
      const toColumnId = target.id;
      await emitAll(
        places.map(({ id, position }) => ({
          type: "task.moved" as const,
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
          boardId: scope.boardId,
          taskId: id,
          actor: eventActor({ via: "system" }),
          payload: { title: titles.get(id)!, fromColumnId: column.id, toColumnId, position },
        })),
      );
    }
    await tx.delete(columns).where(eq(columns.id, column.id));
    await emit({
      type: "column.deleted",
      workspaceId: scope.workspaceId,
      projectId: scope.projectId,
      boardId: scope.boardId,
      actor: eventActor(input.actor),
      payload: {
        columnId: column.id,
        targetColumnId: target?.id ?? null,
        movedTasks: inside.length,
      },
    });
    return { movedTasks: inside.length };
  },
);
