// Tareas (PRD §7.2–§7.6, FLUJO §6–§9): listar, Mis tareas, crear, editar, mover, transferir, papelera,
// asignados y tags. Un arrastre de la web llega aquí como ids y nada más (dnd.drag-data-not-trusted):
// la posición la calcula `core`, que vuelve a resolver y autorizar cada id; cualquier otro campo se
// rechaza por la forma estricta de la entrada.
import {
  addTag,
  createTask,
  DUE_GROUPS,
  getTask,
  listTasks,
  moveTask,
  myTasks,
  removeTag,
  restoreTask,
  setAssignees,
  taskDestinations,
  taskFilters,
  taskListQuery,
  transferTask,
  trashTask,
  updateTask,
} from "@foco/core";
import { z } from "zod";
import { router, sessionProcedure } from "../trpc";
import { given, id, lineInput, taskFieldsInput } from "./inputs";

const task = z.strictObject({ taskId: id });
const taskTag = task.extend({ tagId: id });

export const tasksRouter = router({
  /** Por UUID o por clave (`FOC-42`). */
  get: sessionProcedure
    .input(task)
    .query(({ ctx, input }) => getTask(ctx.services.db, { actor: ctx.actor, ...given(input) })),

  list: sessionProcedure
    .input(z.strictObject({ boardId: id, query: taskListQuery.optional() }))
    .query(({ ctx, input }) => listTasks(ctx.services.db, { actor: ctx.actor, ...given(input) })),

  /** Personas y tags por los que se puede filtrar el tablero. */
  filters: sessionProcedure
    .input(z.strictObject({ boardId: id }))
    .query(({ ctx, input }) => taskFilters(ctx.services.db, { actor: ctx.actor, ...given(input) })),

  mine: sessionProcedure
    .input(
      z.strictObject({
        workspaceId: id,
        group: z.enum(DUE_GROUPS).optional(),
        offset: z.number().int().min(0).max(100_000).optional(),
      }),
    )
    .query(({ ctx, input }) => myTasks(ctx.services.db, { actor: ctx.actor, ...given(input) })),

  create: sessionProcedure
    .input(
      taskFieldsInput.extend({
        boardId: id,
        columnId: id.nullable().optional(),
        parentId: id.nullable().optional(),
        title: lineInput,
      }),
    )
    .mutation(({ ctx, input }) =>
      createTask(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),

  update: sessionProcedure
    .input(task.extend({ changes: taskFieldsInput.extend({ title: lineInput.optional() }) }))
    .mutation(({ ctx, input }) =>
      updateTask(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),

  move: sessionProcedure
    .input(task.extend({ columnId: id, afterTaskId: id.nullable().optional() }))
    .mutation(({ ctx, input }) => moveTask(ctx.services.db, { actor: ctx.actor, ...given(input) })),

  /** Los tableros a los que se puede transferir, con sus columnas. */
  destinations: sessionProcedure
    .input(task)
    .query(({ ctx, input }) =>
      taskDestinations(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),

  transfer: sessionProcedure
    .input(task.extend({ boardId: id, columnId: id.nullable().optional() }))
    .mutation(({ ctx, input }) =>
      transferTask(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),

  trash: sessionProcedure
    .input(task)
    .mutation(({ ctx, input }) =>
      trashTask(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),

  restore: sessionProcedure
    .input(task.extend({ trashedAt: z.string().max(64).optional() }))
    .mutation(({ ctx, input }) =>
      restoreTask(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),

  setAssignees: sessionProcedure
    // La lista entera, o a quién añadir y a quién quitar de la que haya.
    .input(
      z.union([
        task.extend({ userIds: z.array(id).max(100) }),
        task.extend({ add: z.array(id).max(100), remove: z.array(id).max(100) }),
      ]),
    )
    .mutation(({ ctx, input }) =>
      setAssignees(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),

  addTag: sessionProcedure
    .input(taskTag)
    .mutation(({ ctx, input }) => addTag(ctx.services.db, { actor: ctx.actor, ...given(input) })),

  removeTag: sessionProcedure
    .input(taskTag)
    .mutation(({ ctx, input }) =>
      removeTag(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),
});
