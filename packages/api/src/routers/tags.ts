// Tags del workspace (PRD §7.2): crear y renombrar. Ponerlos y quitarlos va por `tasks`.
import { createTag, renameTag } from "@foco/core";
import { z } from "zod";
import { router, sessionProcedure } from "../trpc";
import { given, id, shortText } from "./inputs";

export const tagsRouter = router({
  create: sessionProcedure
    .input(z.strictObject({ workspaceId: id, name: shortText }))
    .mutation(({ ctx, input }) =>
      createTag(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),
  rename: sessionProcedure
    .input(z.strictObject({ tagId: id, name: shortText }))
    .mutation(({ ctx, input }) =>
      renameTag(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),
});
