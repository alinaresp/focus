// Una tarea completa por su UUID o su clave, para `/t/<clave>` (PRD §5.6 y §7.2, FLUJO §9). Se
// resuelve en su workspace, esté o no activo (can.resource-workspace-not-active): quien no puede
// leerla recibe el mismo 404 que por una clave inexistente. Es lo único, con la vista de papelera,
// que alcanza una tarea en la papelera; entonces es solo de lectura.
// Un guest con grant solo de tarea no ve sus contenedores: ni proyecto ni tablero (`place`), ni un
// padre que no puede leer. `allowed`, decidido por `can()`, dice qué controles tienen sentido; cada
// acción lo vuelve a comprobar en su caso de uso.
import { and, asc, eq, exists, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { type Actor, authorize, can } from "../../auth/can";
import { member, organization, user } from "../../db/schema/auth";
import { grants } from "../../db/schema/grants";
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
import { accountCalendar, dueGroup } from "../../work/calendar";
import type { DueGroup } from "../../schemas/task-list";
import { resolveProject } from "../../work/resolve";
import { visibleTags } from "../../work/tag-visibility";
import { type ResolvedTask, resolveTask, shortTime } from "../../work/tasks";
import { readUseCase } from "../define";
import type { Tx } from "../../db/client";

export interface TaskPerson {
  userId: string;
  name: string;
  handle: string;
  image: string | null;
}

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
  allowed: { write: boolean; addSubtask: boolean; createTags: boolean };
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

const personFields = {
  userId: user.id,
  name: user.name,
  handle: user.handle,
  image: user.image,
};
const columnFields = { columnId: columns.id, name: columns.name, category: columns.category };

/** Quién puede leer la tarea (`resource.people`): el equipo y los guests con un grant que la cubre. */
async function readersOf(tx: Tx, task: ResolvedTask): Promise<TaskPerson[]> {
  const covering = [task.taskId, ...(task.parentTaskId === null ? [] : [task.parentTaskId])];
  return tx
    .select(personFields)
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(
      and(
        eq(member.organizationId, task.workspaceId),
        or(
          ne(member.role, "guest"),
          exists(
            tx
              .select({ one: sql`1` })
              .from(grants)
              .where(
                and(
                  eq(grants.userId, member.userId),
                  eq(grants.workspaceId, task.workspaceId),
                  or(
                    and(eq(grants.resourceType, "project"), eq(grants.resourceId, task.projectId)),
                    and(eq(grants.resourceType, "task"), inArray(grants.resourceId, covering)),
                  ),
                ),
              ),
          ),
        ),
      ),
    )
    .orderBy(asc(user.handle));
}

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
    const write = live && (await can(tx, actor, "task.write", task));
    const addSubtask =
      live && task.parentTaskId === null && (await can(tx, actor, "project.write", project));
    const seesPlace = await can(tx, actor, "project.read", project);

    let parent: TaskDetail["parent"] = null;
    if (task.parentTaskId !== null) {
      const found = await resolveTask(tx, task.parentTaskId);
      parent = "hidden";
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
            people: await readersOf(tx, task),
            tags: await visibleTags(tx, actor, task.workspaceId),
          }
        : { columns: [], people: [], tags: [] },
    };
  },
);
