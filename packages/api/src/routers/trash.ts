// La vista de papelera (FLUJO §11). Enviar y restaurar van por `tasks`.
import { listTrash } from "@foco/core";
import { z } from "zod";
import { router, sessionProcedure } from "../trpc";
import { given, id } from "./inputs";

export const trashRouter = router({
  list: sessionProcedure
    .input(
      z.strictObject({
        workspaceId: id,
        cursor: z.string().max(64).nullish(),
        // Lo añade el cliente de tRPC a toda lista por páginas; aquí solo se avanza.
        direction: z.literal("forward").optional(),
      }),
    )
    .query(({ ctx, input: { direction: _, ...input } }) =>
      listTrash(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),
});
