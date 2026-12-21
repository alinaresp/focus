// Personas del workspace (PRD §6.3, DP-06; FLUJO §5): listar según el rol, quitar y cambiar rol.
import { changeMemberRole, listMembers, removeMember } from "@foco/core";
import { z } from "zod";
import { freshSessionProcedure, router, sessionProcedure } from "../trpc";
import { id, workspaceRef } from "./inputs";

export const peopleRouter = router({
  list: sessionProcedure
    .input(workspaceRef)
    .query(({ ctx, input }) => listMembers(ctx.services.db, { actor: ctx.actor, ...input })),

  remove: freshSessionProcedure
    .input(workspaceRef.extend({ userId: id }))
    .mutation(({ ctx, input }) => removeMember(ctx.services.db, { actor: ctx.actor, ...input })),

  changeRole: freshSessionProcedure
    .input(workspaceRef.extend({ userId: id, role: z.string().max(16) }))
    .mutation(({ ctx, input }) =>
      changeMemberRole(ctx.services.db, { actor: ctx.actor, ...input }),
    ),
});
