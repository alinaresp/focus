// Una tarea completa por su UUID o su clave, para `/t/<clave>` (PRD §5.6 y §7.2, FLUJO §9). Se
// resuelve en su workspace, esté o no activo (can.resource-workspace-not-active): quien no puede
// leerla recibe el mismo 404 que por una clave inexistente. Es lo único, con la vista de papelera,
// que alcanza una tarea en la papelera; entonces es solo de lectura.
// Un guest con grant solo de tarea no ve sus contenedores: ni proyecto ni tablero (`place`), ni un
// padre que no puede leer. `allowed`, decidido por `can()`, dice qué controles tienen sentido; cada
// acción lo vuelve a comprobar en su caso de uso.
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { type Actor, authorize, can } from "../../auth/can";
import { organization, user } from "../../db/schema/auth";
import {
  boards,
  checklistItems,
  checklists,
  columns,
  projects,
  tags,
  taskAssignees,
  tasks,
  taskTags,
} from "../../db/schema/work";
import { NotFound } from "../../errors";
import { dedicatedMs } from "../../focus/history";
import { accountCalendar, dueGroup } from "../../work/calendar";
import type { DueGroup } from "../../schemas/task-list";
import { resolveProject } from "../../work/resolve";
import { personFields, readersOf, type TaskPerson } from "../../work/people";
import { visibleTags } from "../../work/tag-visibility";
import { resolveTask, shortTime } from "../../work/tasks";
import { readUseCase } from "../define";

export interface TaskTag {
  tagId: string;
  name: string;
}

export interface TaskColumn {
  columnId: string;
  name: string;
  category: string;
}

export interface TaskDetail {
  taskId: string;
  key: string;
  title: string;
  descriptionMd: string;
  priority: string;
  startDate: string | null;
  startTime: string | null;
  dueDate: string | null;
  dueTime: string | null;
  dueGroup: DueGroup;
  estimateMinutes: number | null;
  /** Tiempo dedicado: los focos completados de todas las cuentas, en milisegundos. */
  dedicatedMs: number;
  trashed: boolean;
  archived: boolean;
  workspace: { workspaceId: string; slug: string };
  /** Dónde vive; `null` si quien mira no puede leer el proyecto. */
  place: {
    project: { slug: string; name: string };
    board: { boardId: string; slug: string; name: string };
  } | null;
  /** La tarea padre; `hidden` si lo es pero quien mira no puede leerla. */
  parent: { key: string; title: string } | "hidden" | null;
  allowed: {
    write: boolean;
    addSubtask: boolean;
    createTags: boolean;
    /** A otro tablero: no una subtarea, ni quien solo tiene un grant de la tarea (FLUJO §10). */
    transfer: boolean;
    /** Está en la papelera y puede volver; una subtarea, no antes que su padre. */
    restore: boolean;
  };
  column: TaskColumn | null;
  assignees: TaskPerson[];
  tags: TaskTag[];
  checklists: {
    checklistId: string;
    name: string;
    items: { itemId: string; text: string; done: boolean }[];
  }[];
  subtasks: { key: string; title: string; column: TaskColumn | null }[];
  /** Para elegir al editar; vacío para quien no puede escribir. */
  options: { columns: TaskColumn[]; people: TaskPerson[]; tags: TaskTag[] };
}

const columnFields = { columnId: columns.id, name: columns.name, category: columns.category };

export const getTask = readUseCase(
  "tasks.get",
  async (
    tx,
    input: { actor: Actor; taskId: string; now?: Temporal.Instant },
  ): Promise<TaskDetail> => {
    const { actor } = input;
    const task = await resolveTask(tx, input.taskId, undefined, actor);
    await authorize(tx, actor, "task.read", task);
    const project = await resolveProject(tx, task.projectId);
    const [row] = await tx
      .select({
        key: sql<string>`${organization.key} || '-' || ${tasks.number}`,
        workspaceSlug: organization.slug,
        title: tasks.title,
        descriptionMd: tasks.descriptionMd,
        priority: tasks.priority,
        startDate: tasks.startDate,
        startTime: tasks.startTime,
        dueDate: tasks.dueDate,
        dueTime: tasks.dueTime,
        estimateMinutes: tasks.estimateMinutes,
        boardSlug: boards.slug,
        boardName: boards.name,
        projectSlug: projects.slug,
        projectName: projects.name,
      })
      .from(tasks)
      .innerJoin(organization, eq(organization.id, tasks.workspaceId))
      .innerJoin(boards, eq(boards.id, tasks.boardId))
      .innerJoin(projects, eq(projects.id, boards.projectId))
      .where(eq(tasks.id, task.taskId));
    if (row === undefined) throw new NotFound("task");

    const live = !task.trashed && !project.archived;
    const mayWrite = !project.archived && (await can(tx, actor, "task.write", task));
    const write = live && mayWrite;
    const addSubtask =
      live && task.parentTaskId === null && (await can(tx, actor, "project.write", project));
    const seesPlace = await can(tx, actor, "project.read", project);

    let parent: TaskDetail["parent"] = null;
    let parentTrashed = false;
    if (task.parentTaskId !== null) {
      const found = await resolveTask(tx, task.parentTaskId);
      parent = "hidden";
      parentTrashed = found.trashed;
      if (await can(tx, actor, "task.read", found)) {
        const [named] = await tx
          .select({ key: sql<string>`${organization.key} || '-' || ${tasks.number}` })
          .from(tasks)
          .innerJoin(organization, eq(organization.id, tasks.workspaceId))
          .where(eq(tasks.id, found.taskId));
        parent = { key: named!.key, title: found.title };
      }
    }

    const boardColumns = await tx
      .select(columnFields)
      .from(columns)
      .where(eq(columns.boardId, task.boardId))
      .orderBy(asc(columns.position), asc(columns.id));
    const columnOf = (id: string | null) =>
      boardColumns.find((column) => column.columnId === id) ?? null;

    const assignees = await tx
      .select(personFields)
      .from(taskAssignees)
      .innerJoin(user, eq(user.id, taskAssignees.userId))
      .where(eq(taskAssignees.taskId, task.taskId))
      .orderBy(asc(taskAssignees.createdAt), asc(user.id));
    const ownTags = await tx
      .select({ tagId: tags.id, name: tags.name })
      .from(taskTags)
      .innerJoin(tags, eq(tags.id, taskTags.tagId))
      .where(eq(taskTags.taskId, task.taskId))
      .orderBy(asc(sql`lower(${tags.name})`));

    const lists = await tx
      .select({ checklistId: checklists.id, name: checklists.title })
      .from(checklists)
      .where(eq(checklists.taskId, task.taskId))
      .orderBy(asc(checklists.position), asc(checklists.id));
    const items = await tx
      .select({
        checklistId: checklistItems.checklistId,
        itemId: checklistItems.id,
        text: checklistItems.text,
        done: checklistItems.done,
      })
      .from(checklistItems)
      .innerJoin(checklists, eq(checklists.id, checklistItems.checklistId))
      .where(eq(checklists.taskId, task.taskId))
      .orderBy(asc(checklistItems.position), asc(checklistItems.id));

    // Leer una tarea da sus subtareas (PRD §5.3). Las de la papelera no aparecen.
    const children = await tx
      .select({
        key: sql<string>`${organization.key} || '-' || ${tasks.number}`,
        title: tasks.title,
        columnId: tasks.columnId,
      })
      .from(tasks)
      .innerJoin(organization, eq(organization.id, tasks.workspaceId))
      .where(and(eq(tasks.parentId, task.taskId), isNull(tasks.deletedAt)))
      .orderBy(asc(tasks.position), asc(tasks.number));

    const calendar = await accountCalendar(
      tx,
      actor.via === "system" ? null : actor.userId,
      input.now,
    );
    return {
      taskId: task.taskId,
      key: row.key,
      title: row.title,
      descriptionMd: row.descriptionMd,
      priority: row.priority,
      startDate: row.startDate,
      startTime: shortTime(row.startTime),
      dueDate: row.dueDate,
      dueTime: shortTime(row.dueTime),
      dueGroup: dueGroup(row.dueDate, calendar),
      estimateMinutes: row.estimateMinutes,
      dedicatedMs: await dedicatedMs(tx, task.taskId),
      trashed: task.trashed,
      archived: project.archived,
      workspace: { workspaceId: task.workspaceId, slug: row.workspaceSlug },
      place: seesPlace
        ? {
            project: { slug: row.projectSlug, name: row.projectName },
            board: { boardId: task.boardId, slug: row.boardSlug, name: row.boardName },
          }
        : null,
      parent,
      allowed: {
        write,
        addSubtask,
        // Lo mismo que crear una subtarea: escribir en el proyecto y no ser una de ellas.
        transfer: write && addSubtask,
        restore: task.trashed && mayWrite && !parentTrashed,
        createTags:
          write &&
          (await can(tx, actor, "structure.create", {
            kind: "workspace",
            workspaceId: task.workspaceId,
          })),
      },
      column: columnOf(task.columnId),
      assignees,
      tags: ownTags,
      checklists: lists.map((list) => ({
        ...list,
        items: items
          .filter((item) => item.checklistId === list.checklistId)
          .map(({ itemId, text, done }) => ({ itemId, text, done })),
      })),
      subtasks: children.map(({ columnId, ...child }) => ({
        ...child,
        column: columnOf(columnId),
      })),
      options: write
        ? {
            columns: boardColumns,
            people: await readersOf(tx, task, [
              task.taskId,
              ...(task.parentTaskId === null ? [] : [task.parentTaskId]),
            ]),
            tags: await visibleTags(tx, actor, task.workspaceId),
          }
        : { columns: [], people: [], tags: [] },
    };
  },
);
