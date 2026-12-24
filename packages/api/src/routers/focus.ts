// Foco (PRD §10, FLUJO §12): la sesión de la cuenta, sus ajustes, estadísticas y CSV. Siempre los de
// quien llama: ninguna entrada admite otra cuenta (adv.token.stats-other-user), y el tiempo sale del
// servidor, así que tampoco se admite ninguna hora.
import {
  discardFocus,
  exportFocus,
  focusSettingsChange,
  focusStats,
  focusStatus,
  getFocusSettings,
  pauseFocus,
  resumeFocus,
  sessionKind,
  startFocus,
  stopFocus,
  updateFocusSettings,
} from "@foco/core";
import { z } from "zod";
import { focusProcedure, router, startFocusProcedure } from "../trpc";
import { given, id } from "./inputs";

/** La sesión que veía quien pulsa: si ya es otra, no se toca. */
const current = z.strictObject({ sessionId: id.optional() });
const day = z.string().max(10);
const history = z.strictObject({
  from: day.optional(),
  to: day.optional(),
  days: z.number().optional(),
  workspaceId: id.optional(),
  taskId: id.optional(),
});

export const focusRouter = router({
  status: focusProcedure.query(({ ctx }) => focusStatus(ctx.services.db, { actor: ctx.actor })),

  start: startFocusProcedure
    .input(
      z.strictObject({
        kind: sessionKind,
        minutes: z.number().optional(),
        taskId: id.optional(),
      }),
    )
    .mutation(({ ctx, input }) =>
      startFocus(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),

  pause: focusProcedure
    .input(current)
    .mutation(({ ctx, input }) =>
      pauseFocus(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),
  resume: focusProcedure
    .input(current)
    .mutation(({ ctx, input }) =>
      resumeFocus(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),
  stop: focusProcedure
    .input(current)
    .mutation(({ ctx, input }) =>
      stopFocus(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),
  discard: focusProcedure
    .input(current)
    .mutation(({ ctx, input }) =>
      discardFocus(ctx.services.db, { actor: ctx.actor, ...given(input) }),
    ),

  settings: focusProcedure.query(({ ctx }) =>
    getFocusSettings(ctx.services.db, { actor: ctx.actor }),
  ),
  updateSettings: focusProcedure
    .input(focusSettingsChange)
    .mutation(({ ctx, input }) =>
      updateFocusSettings(ctx.services.db, { actor: ctx.actor, changes: given(input) }),
    ),

  stats: focusProcedure
    .input(history)
    .query(({ ctx, input }) => focusStats(ctx.services.db, { actor: ctx.actor, ...given(input) })),
  export: focusProcedure
    .input(history)
    .query(({ ctx, input }) => exportFocus(ctx.services.db, { actor: ctx.actor, ...given(input) })),
});
