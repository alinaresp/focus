// Workspaces (PRD §6.2–§6.3, FLUJO §2 y §5): listar, inicio, sugerir clave, crear, renombrar,
// borrar y transferir la propiedad. Solo validan la entrada y llaman a `core`.
import {
  canCreateWorkspace,
  createWorkspace,
  deleteWorkspace,
  listWorkspaces,
  renameWorkspace,
  resolveHome,
  suggestWorkspaceKey,
  workspaceSettings,
  workspaceStructure,
  transferOwnership,
} from "@foco/core";
import { z } from "zod";
import { deliver } from "../deliver";
import { freshSessionProcedure, readProcedure, router, sessionProcedure } from "../trpc";
import { id, keyText, shortText, workspaceRef } from "./inputs";

export const workspacesRouter = router({
  list: readProcedure.query(({ ctx }) => listWorkspaces(ctx.services.db, { actor: ctx.actor })),

  /** Adónde lleva el inicio (`/me`) a esta sesión. Con la sesión de la base: una cookie cacheada
   * atrasada mostraría un workspace que ya no es el activo. `slug`, el del enlace que se abrió. */
  home: freshSessionProcedure
    .input(z.strictObject({ slug: z.string().max(64) }).optional())
    .query(({ ctx, input }) =>
      resolveHome(ctx.services.db, {
        actor: ctx.actor,
        signupEmails: ctx.services.signupEmails,
        ...input,
      }),
    ),

  /** Ajustes de un workspace por su dirección: datos, rol y acciones permitidas. Con la sesión de
   * la base, como toda gestión de personas. */
  settings: freshSessionProcedure
    .input(z.strictObject({ slug: z.string().max(64) }))
    .query(({ ctx, input }) =>
      workspaceSettings(ctx.services.db, { actor: ctx.actor, slug: input.slug }),
    ),

  /** Proyectos, carpetas y tableros de un workspace por su dirección, para la barra lateral, con
   * lo que quien mira puede hacer en ellos (FLUJO §7). */
  structure: readProcedure
    .input(z.strictObject({ slug: z.string().max(64) }))
    .query(({ ctx, input }) =>
      workspaceStructure(ctx.services.db, { actor: ctx.actor, slug: input.slug }),
    ),

  canCreate: sessionProcedure.query(({ ctx }) =>
    canCreateWorkspace(ctx.services.db, {
      actor: ctx.actor,
      signupEmails: ctx.services.signupEmails,
    }),
  ),

  suggestKey: sessionProcedure.input(z.strictObject({ name: shortText })).query(({ ctx, input }) =>
    suggestWorkspaceKey(ctx.services.db, {
      actor: ctx.actor,
      signupEmails: ctx.services.signupEmails,
      name: input.name,
    }),
  ),

  create: freshSessionProcedure
    .input(z.strictObject({ name: shortText, key: keyText }))
    .mutation(({ ctx, input }) =>
      createWorkspace(ctx.services.db, {
        actor: ctx.actor,
        signupEmails: ctx.services.signupEmails,
        ...input,
      }),
    ),

  rename: freshSessionProcedure
    .input(workspaceRef.extend({ name: shortText }))
    .mutation(({ ctx, input }) => renameWorkspace(ctx.services.db, { actor: ctx.actor, ...input })),

  delete: freshSessionProcedure
    .input(workspaceRef.extend({ confirmKey: keyText }))
    .mutation(async ({ ctx, input }) => {
      await deleteWorkspace(ctx.services.db, { actor: ctx.actor, ...input });
      return { deleted: true as const };
    }),

  transferOwnership: freshSessionProcedure
    .input(workspaceRef.extend({ toUserId: id, confirmKey: keyText }))
    .mutation(async ({ ctx, input }) => {
      const { ownerId, email } = await transferOwnership(ctx.services.db, {
        actor: ctx.actor,
        ...input,
      });
      const { workspaceSlug, ...params } = email;
      const emailSent = await deliver(ctx, "ownership-transfer", () =>
        ctx.services.mailer.ownershipTransfer({
          ...params,
          // Lleva a los ajustes que ahora administra (una ruta del mapa de FLUJO).
          url: `${ctx.services.appUrl}/w/${encodeURIComponent(workspaceSlug)}/ajustes/general`,
        }),
      );
      return { ownerId, emailSent };
    }),
});
