// Transferir una tarea a otro tablero, quizá de otro proyecto del mismo workspace (PRD §8.2, FLUJO
// §10): misma clave, y con ella sus subtareas (también las de la papelera), asignados, tags,
// checklists y comentarios, que cuelgan del id. Exige `task.write` en origen y `project.write` en el
// destino; un tablero de otro workspace, o de un proyecto que el actor no ve, no existe
// (idor.transfer-to-board-of-other-workspace). Una subtarea no se transfiere sola.
// Va a la columna indicada o, si no, a la primera del destino con la categoría de la actual; sin
// ninguna equivalente, hay que elegirla. Cada subtarea va a la primera de su categoría o, si no hay,
// a la de su padre; conserva su orden entre hermanas.
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { generateKeyBetween } from "fractional-indexing";
import { type Actor, authorize } from "../../auth/can";
import type { Tx } from "../../db/client";
import { member } from "../../db/schema/auth";
import { columns, tasks } from "../../db/schema/work";
import { Conflict, Forbidden, Invalid, NotFound } from "../../errors";
import { eventActor } from "../../events/actor";
import { columnIn, columnsOf } from "../../work/columns";
import { lockBoard, resolveBoard, resolveProject } from "../../work/resolve";
import { lockColumnPositions, writableTask } from "../../work/tasks";
import { writeUseCase } from "../define";

/** Si el actor entra al workspace como guest (por su rol, no por los scopes de su token). */
async function isGuest(tx: Tx, actor: Actor, workspaceId: string): Promise<boolean> {
  if (actor.via === "system") return false;
  const [row] = await tx
    .select({ role: member.role })
    .from(member)
    .where(and(eq(member.organizationId, workspaceId), eq(member.userId, actor.userId)));
  return row?.role === "guest";
}

export const transferTask = writeUseCase(
  "tasks.transfer",
  async (
    { tx, emit },
    input: { actor: Actor; taskId: string; boardId: string; columnId?: string | null },
  ): Promise<{ boardId: string; columnId: string }> => {
    const task = await writableTask(tx, input.actor, input.taskId, "update");
    if (task.parentTaskId !== null) throw new Invalid("subtask_follows_parent", ["taskId"]);
    // Las subtareas, antes que nada del destino: así dos transferencias o un movimiento de una
    // subtarea no se cruzan con el turno de una columna (TRD D47).
    await tx
      .select({ id: tasks.id })
      .from(tasks)
      .where(eq(tasks.parentId, task.taskId))
      .for("no key update");
    const target = await resolveBoard(tx, input.boardId).catch(() => {
      throw new NotFound("board");
    });
    if (target.workspaceId !== task.workspaceId) throw new NotFound("board");
    const project = await resolveProject(tx, target.projectId, "share");
    await authorize(tx, input.actor, "project.write", project);
    // Solo tras ver que el destino es visible: si no, el mismo tablero delataría que existe.
    if (target.boardId === task.boardId) throw new Invalid("same_board", ["boardId"]);
    // Un guest solo transfiere dentro del proyecto compartido (FLUJO §10), aunque tenga edit en
    // otro: lo contrario cambiaría quién puede leer la tarea. Ve el destino, así que es 403.
    if (
      project.projectId !== task.projectId &&
      (await isGuest(tx, input.actor, task.workspaceId))
    ) {
      throw new Forbidden("project", "project.write");
    }
    if (project.archived) throw new Conflict("project_archived");
    // El de origen ya está en `FOR SHARE` (writableTask); el destino, también, para que nadie borre
    // sus columnas mientras tanto.
    await lockBoard(tx, target.boardId, "share");

    const destination = await columnsOf(tx, target.boardId);
    const [current] =
      task.columnId === null
        ? []
        : await tx
            .select({ category: columns.category })
            .from(columns)
            .where(eq(columns.id, task.columnId));
    const firstOf = (category: string | undefined) =>
      destination.find((column) => column.category === category);
    let column;
    if (input.columnId === undefined || input.columnId === null) {
      column = firstOf(current?.category);
      if (column === undefined) throw new Conflict("column_required");
    } else {
      column = await columnIn(tx, target.boardId, input.columnId);
      if (column === undefined) throw new NotFound("column");
    }
    await lockColumnPositions(tx, column.id);

    // Ya bloqueadas arriba; se leen ahora con su columna.
    const subtasks = await tx
      .select({ id: tasks.id, columnId: tasks.columnId, category: columns.category })
      .from(tasks)
      .leftJoin(columns, eq(columns.id, tasks.columnId))
      .where(eq(tasks.parentId, task.taskId))
      .orderBy(asc(tasks.position));

    const [last] = await tx
      .select({ position: tasks.position })
      .from(tasks)
      .where(and(eq(tasks.columnId, column.id), isNull(tasks.parentId)))
      .orderBy(desc(tasks.position))
      .limit(1);
    const position = generateKeyBetween(last?.position ?? null, null);
    // La clave foránea padre-tablero es diferida: padre y subtareas pueden cambiar en cualquier orden.
    await tx
      .update(tasks)
      .set({ boardId: target.boardId, columnId: column.id, position })
      .where(eq(tasks.id, task.taskId));
    for (const subtask of subtasks) {
      const columnId =
        subtask.columnId === null
          ? null
          : (firstOf(subtask.category ?? undefined)?.id ?? column.id);
      await tx
        .update(tasks)
        .set({ boardId: target.boardId, columnId })
        .where(eq(tasks.id, subtask.id));
    }
    await emit({
      type: "task.transferred",
      workspaceId: task.workspaceId,
      projectId: project.projectId,
      boardId: target.boardId,
      taskId: task.taskId,
      actor: eventActor(input.actor),
      payload: {
        title: task.title,
        fromProjectId: task.projectId,
        fromBoardId: task.boardId,
        columnId: column.id,
        position,
        subtasks: subtasks.length,
      },
    });
    return { boardId: target.boardId, columnId: column.id };
  },
);
