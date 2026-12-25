// Crear una tarea o una subtarea (PRD §7.2): quien puede escribir en el proyecto (`project.write`:
// owner, admin, member y guests con grant `edit` del proyecto). La clave sale de
// `next_task_number` del workspace, que se incrementa con la fila bloqueada: dos altas a la vez
// nunca repiten número y los números no dejan huecos salvo por una transacción deshecha.
// Una subtarea vive en el tablero de su padre; un padre de otro tablero o workspace no existe para
// el alta (idor.subtask-parent-from-other-board), y uno que ya es subtarea se rechaza
// (tasks.subtask-single-level; el trigger de la base también lo impide).
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { generateKeyBetween } from "fractional-indexing";
import { type Actor, authorize } from "../../auth/can";
import { organization } from "../../db/schema/auth";
import { tasks } from "../../db/schema/work";
import { Conflict, Invalid, NotFound } from "../../errors";
import { eventActor } from "../../events/actor";
import { type TaskFields, scheduleProblem, taskFields } from "../../schemas/task";
import { columnIn, columnsOf } from "../../work/columns";
import { lockBoard, requireReadCommitted, resolveBoard, resolveProject } from "../../work/resolve";
import { lockColumnPositions, resolveTask } from "../../work/tasks";
import { writeUseCase } from "../define";

export type CreateTaskInput = {
  actor: Actor;
  boardId: string;
  /** Por defecto, la primera columna del tablero. */
  columnId?: string | null;
  parentId?: string | null;
  title: string;
} & Omit<TaskFields, "title">;

export const createTask = writeUseCase(
  "tasks.create",
  async (
    { tx, emit },
    input: CreateTaskInput,
  ): Promise<{ taskId: string; key: string; number: number }> => {
    const { actor, boardId, columnId, parentId, ...fields } = input;
    // Los datos se validan antes de tomar bloqueos: una entrada enorme no los retiene.
    const parsed = taskFields.safeParse(fields);
    if (!parsed.success) {
      throw new Invalid(
        "task_invalid",
        parsed.error.issues.map((issue) => String(issue.path[0])),
      );
    }
    const values = parsed.data;
    if (values.title === undefined) throw new Invalid("task_invalid", ["title"]);
    const schedule = {
      startDate: values.startDate ?? null,
      startTime: values.startTime ?? null,
      dueDate: values.dueDate ?? null,
      dueTime: values.dueTime ?? null,
    };
    const problem = scheduleProblem(schedule);
    if (problem !== null) throw new Invalid(problem, ["startDate", "dueDate"]);

    const board = await resolveBoard(tx, boardId);
    const project = await resolveProject(tx, board.projectId, "share");
    // Un token crea en el workspace que declara (PRD §5.5): el id de un tablero de otro no existe.
    if (
      actor.via === "token" &&
      actor.activeWorkspaceId !== null &&
      actor.activeWorkspaceId !== project.workspaceId
    ) {
      throw new NotFound("board");
    }
    await authorize(tx, actor, "project.write", project);
    if (project.archived) throw new Conflict("project_archived");
    await lockBoard(tx, board.boardId, "share");

    let parent: string | null = null;
    if (parentId !== undefined && parentId !== null) {
      // Primero sin bloqueo y solo en los workspaces del actor: un padre de otro tablero o workspace
      // responde como uno inexistente, sin esperar a nadie (TRD D49).
      const seen = await resolveTask(tx, parentId, undefined, input.actor);
      if (seen.boardId !== board.boardId) throw new NotFound("task");
      // `NO KEY UPDATE`, no `KEY SHARE`: el trigger de nivel único escribe en el padre, y subir de un
      // bloqueo a otro con una transferencia esperando sería un interbloqueo (TRD D47).
      const found = await resolveTask(tx, seen.taskId, "no key update");
      if (found.boardId !== board.boardId) throw new NotFound("task");
      if (found.trashed) throw new Conflict("task_trashed");
      if (found.parentTaskId !== null) throw new Invalid("parent_is_subtask", ["parentId"]);
      parent = found.taskId;
    }

    const column =
      columnId === undefined || columnId === null
        ? (await columnsOf(tx, board.boardId))[0]
        : await columnIn(tx, board.boardId, columnId);
    if (column === undefined) throw new NotFound("column");

    // Bloquea la fila del workspace hasta confirmar: las altas del workspace van de una en una
    // desde aquí, y lo que leen después ya incluye a la anterior.
    const [counter] = await tx
      .update(organization)
      .set({ nextTaskNumber: sql`${organization.nextTaskNumber} + 1` })
      .where(eq(organization.id, project.workspaceId))
      .returning({ next: organization.nextTaskNumber, key: organization.key });
    if (counter === undefined) throw new NotFound("workspace");
    const number = counter.next - 1;
    await requireReadCommitted(tx);

    // Al final de su columna o, si es subtarea, de sus hermanas (ordenadas por el contador).
    if (parent === null) await lockColumnPositions(tx, column.id);
    const [last] = await tx
      .select({ position: tasks.position })
      .from(tasks)
      .where(
        parent === null
          ? and(eq(tasks.columnId, column.id), isNull(tasks.parentId))
          : eq(tasks.parentId, parent),
      )
      .orderBy(desc(tasks.position))
      .limit(1);
    const position = generateKeyBetween(last?.position ?? null, null);
    const createdBy = actor.via === "system" ? null : actor.userId;
    const [row] = await tx
      .insert(tasks)
      .values({
        workspaceId: project.workspaceId,
        number,
        boardId: board.boardId,
        columnId: column.id,
        parentId: parent,
        title: values.title,
        descriptionMd: values.descriptionMd ?? "",
        priority: values.priority ?? "none",
        ...schedule,
        estimateMinutes: values.estimateMinutes ?? null,
        position,
        createdBy,
      })
      .returning({ id: tasks.id });
    const key = `${counter.key}-${number}`;
    await emit({
      type: "task.created",
      workspaceId: project.workspaceId,
      projectId: project.projectId,
      boardId: board.boardId,
      taskId: row!.id,
      actor: eventActor(actor),
      payload: {
        key,
        number,
        title: values.title,
        columnId: column.id,
        parentId: parent,
        position,
      },
    });
    return { taskId: row!.id, key, number };
  },
);
