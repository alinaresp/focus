// La sesión web (TRD §9, D38): cambiar el workspace activo. Lo hace `core` en una sola sentencia
// condicionada a la membresía y, si se manda `expected`, al activo que la página vio.
import { setActiveWorkspace } from "@foco/core";
import { z } from "zod";
import { freshSessionProcedure, router } from "../trpc";
import { id } from "./inputs";

export const sessionRouter = router({
  setActive: freshSessionProcedure
    .input(z.strictObject({ workspaceId: id.nullable(), expected: id.nullable().optional() }))
    .mutation(({ ctx, input }) =>
      setActiveWorkspace(ctx.services.db, {
        sessionId: ctx.sessionId,
        userId: ctx.actor.userId,
        workspaceId: input.workspaceId,
        ...(input.expected === undefined ? {} : { expected: input.expected }),
      }),
    ),
});
