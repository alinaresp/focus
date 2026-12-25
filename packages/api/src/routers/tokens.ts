// Los tokens personales de la cuenta (PRD §6.5): solo desde una sesión web, leída de la base.
import { createToken, currentToken, listTokens, revokeToken } from "@foco/core";
import { newTokenInput } from "@foco/core/token-forms";
import { z } from "zod";
import { freshSessionProcedure, router, tokenProcedure } from "../trpc";
import { id } from "./inputs";

export const tokensRouter = router({
  /** De quién es el token de la petición. Con `X-Foco-Workspace`, además, si puede usarlo. */
  current: tokenProcedure.query(({ ctx }) =>
    currentToken(ctx.services.db, {
      tokenId: ctx.actor.tokenId,
      workspaceId: ctx.actor.activeWorkspaceId,
    }),
  ),
  list: freshSessionProcedure.query(({ ctx }) => listTokens(ctx.services.db, { actor: ctx.actor })),
  /** La única respuesta que lleva el valor. */
  create: freshSessionProcedure
    .input(newTokenInput)
    .mutation(({ ctx, input }) =>
      createToken(ctx.services.db, { actor: ctx.actor, sessionId: ctx.sessionId, ...input }),
    ),
  revoke: freshSessionProcedure
    .input(z.strictObject({ tokenId: id }))
    .mutation(({ ctx, input }) =>
      revokeToken(ctx.services.db, { actor: ctx.actor, tokenId: input.tokenId }),
    ),
});
