// Estructura del trabajo (PRD §7.1, FLUJO §7): proyectos, carpetas y tableros. Solo validan la forma
// de la entrada y llaman a `core`, que decide permisos y reglas.
import {
  archiveProject,
  createBoard,
  createFolder,
  createProject,
  deleteBoard,
  deleteFolder,
  moveBoard,
  renameBoard,
  renameFolder,
  renameProject,
  unarchiveProject,
} from "@foco/core";
import { z } from "zod";
import { router, sessionProcedure, writeProcedure } from "../trpc";
import { given, id, shortText } from "./inputs";

const project = z.strictObject({ projectId: id });
const folder = z.strictObject({ folderId: id });
const board = z.strictObject({ boardId: id });

export const projectsRouter = router({
  create: writeProcedure
    .input(z.strictObject({ workspaceId: id, name: shortText }))
    .mutation(({ ctx, input }) =>
      createProject(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),
  rename: writeProcedure
    .input(project.extend({ name: shortText }))
    .mutation(({ ctx, input }) =>
      renameProject(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),
  archive: sessionProcedure
    .input(project)
    .mutation(({ ctx, input }) =>
      archiveProject(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),
  unarchive: sessionProcedure
    .input(project)
    .mutation(({ ctx, input }) =>
      unarchiveProject(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),
});

export const foldersRouter = router({
  create: writeProcedure
    .input(project.extend({ name: shortText }))
    .mutation(({ ctx, input }) =>
      createFolder(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),
  rename: writeProcedure
    .input(folder.extend({ name: shortText }))
    .mutation(({ ctx, input }) =>
      renameFolder(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),
  delete: sessionProcedure
    .input(folder)
    .mutation(({ ctx, input }) =>
      deleteFolder(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),
});

export const boardsRouter = router({
  create: writeProcedure
    .input(project.extend({ folderId: id.nullable().optional(), name: shortText }))
    .mutation(({ ctx, input }) =>
      createBoard(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),
  rename: writeProcedure
    .input(board.extend({ name: shortText }))
    .mutation(({ ctx, input }) =>
      renameBoard(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),
  move: writeProcedure
    .input(board.extend({ folderId: id.nullable() }))
    .mutation(({ ctx, input }) =>
      moveBoard(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),
  delete: sessionProcedure
    .input(board)
    .mutation(({ ctx, input }) =>
      deleteBoard(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),
});
