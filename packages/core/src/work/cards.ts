// Lo que una tarjeta o fila muestra además de la tarea (DESIGN-SYSTEM §6): asignados, tags,
// subtareas hechas / total y checklist hechos / total, para un lote de tareas en pocas consultas.
// Solo cuenta lo que no está en la papelera.
import { and, count, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Tx } from "../db/client";
import {
  checklistItems,
  checklists,
  columns,
  taskAssignees,
  tasks,
  taskTags,
} from "../db/schema/work";

export interface CardExtras {
  assigneeIds: string[];
  tagIds: string[];
  subtasks: { done: number; total: number };
  checklist: { done: number; total: number };
}

export async function cardExtras(
  tx: Tx,
  taskIds: readonly string[],
): Promise<Map<string, CardExtras>> {
  const extras = new Map<string, CardExtras>(
    taskIds.map((id) => [
      id,
      {
        assigneeIds: [],
        tagIds: [],
        subtasks: { done: 0, total: 0 },
        checklist: { done: 0, total: 0 },
      },
    ]),
  );
  if (taskIds.length === 0) return extras;
  const ids = [...taskIds];
  for (const row of await tx
    .select({ taskId: taskAssignees.taskId, userId: taskAssignees.userId })
    .from(taskAssignees)
    .where(inArray(taskAssignees.taskId, ids))
    .orderBy(taskAssignees.createdAt, taskAssignees.userId)) {
    extras.get(row.taskId)!.assigneeIds.push(row.userId);
  }
  for (const row of await tx
    .select({ taskId: taskTags.taskId, tagId: taskTags.tagId })
    .from(taskTags)
    .where(inArray(taskTags.taskId, ids))
    .orderBy(taskTags.tagId)) {
    extras.get(row.taskId)!.tagIds.push(row.tagId);
  }
  // Una subtarea está hecha si su columna es de categoría hecha o cerrada.
  for (const row of await tx
    .select({
      parentId: tasks.parentId,
      total: count(),
      done: sql<number>`count(*) FILTER (WHERE ${columns.category} IN ('done', 'closed'))::int`,
    })
    .from(tasks)
    .leftJoin(columns, eq(columns.id, tasks.columnId))
    .where(and(inArray(tasks.parentId, ids), isNull(tasks.deletedAt)))
    .groupBy(tasks.parentId)) {
    extras.get(row.parentId!)!.subtasks = { done: row.done, total: row.total };
  }
  for (const row of await tx
    .select({
      taskId: checklists.taskId,
      total: count(),
      done: sql<number>`count(*) FILTER (WHERE ${checklistItems.done})::int`,
    })
    .from(checklistItems)
    .innerJoin(checklists, eq(checklists.id, checklistItems.checklistId))
    .where(inArray(checklists.taskId, ids))
    .groupBy(checklists.taskId)) {
    extras.get(row.taskId)!.checklist = { done: row.done, total: row.total };
  }
  return extras;
}
