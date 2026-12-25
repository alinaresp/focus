// La sesión web (TRD §9, D38): de quién es, sus ajustes de cuenta y cambiar el workspace activo. Esto
// último lo hace `core` en una sola sentencia condicionada a la membresía y, si se manda `expected`,
// al activo que la página vio.
import { accountSettings, accountSummary, setActiveWorkspace } from "@foco/core";
import { z } from "zod";
import { freshSessionProcedure, router, sessionProcedure } from "../trpc";
import { id } from "./inputs";

export const sessionRouter = router({
  /** Para el menú de la cuenta, en el marco de la app. */
  account: sessionProcedure.query(({ ctx }) =>
    accountSummary(ctx.services.db, {
      actor: ctx.actor,
      signupEmails: ctx.services.signupEmails,
    }),
  ),

  /** `/ajustes/cuenta`: con la sesión de la base, como todo lo que administra la cuenta. */
  settings: freshSessionProcedure.query(({ ctx }) =>
    accountSettings(ctx.services.db, { actor: ctx.actor, sessionId: ctx.sessionId }),
  ),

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
