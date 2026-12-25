// Invitaciones (PRD §6.3–§6.4, D21, D33; FLUJO §3 y §4): invitar, cancelar, reenviar y aceptar.
// Invitar y reenviar envían el email con los datos que `core` leyó de la base, tras confirmar, y
// tienen un cupo propio por cuenta: cada uno llega al buzón de alguien.
import {
  acceptInvitation,
  cancelInvitation,
  createInvitation,
  type InvitationEmail,
  previewInvitation,
  resendInvitation,
} from "@foco/core";
import { z } from "zod";
import { deliver } from "../deliver";
import { type Context, freshSessionProcedure, procedure, router } from "../trpc";
import { id, workspaceRef } from "./inputs";

const grantInput = z.strictObject({
  resourceType: z.string().max(16),
  resourceId: id,
  level: z.string().max(16),
});

function sendInvitation(ctx: Context, email: InvitationEmail) {
  const { invitationId, ...params } = email;
  return deliver(ctx, "invitation", () =>
    ctx.services.mailer.invitation({
      ...params,
      url: `${ctx.services.appUrl}/invitacion/${encodeURIComponent(invitationId)}`,
    }),
  );
}

export const invitationsRouter = router({
  create: freshSessionProcedure
    .input(
      workspaceRef.extend({
        email: z.string().max(320),
        role: z.string().max(16),
        grant: grantInput.optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const result = await createInvitation(ctx.services.db, {
        actor: ctx.actor,
        ...input,
        reserveEmail: () => ctx.limitEmails.consume(ctx.actor.userId),
      });
      if (result.outcome === "granted") return { outcome: "granted" as const };
      return {
        outcome: "invited" as const,
        invitationId: result.invitationId,
        emailSent: await sendInvitation(ctx, result.email),
      };
    }),

  cancel: freshSessionProcedure
    .input(workspaceRef.extend({ invitationId: id }))
    .mutation(({ ctx, input }) =>
      cancelInvitation(ctx.services.db, { actor: ctx.actor, ...input }),
    ),

  resend: freshSessionProcedure
    .input(workspaceRef.extend({ invitationId: id }))
    .mutation(async ({ ctx, input }) => {
      const { invitationId, email } = await resendInvitation(ctx.services.db, {
        actor: ctx.actor,
        ...input,
        reserveEmail: () => ctx.limitEmails.consume(ctx.actor.userId),
      });
      return { invitationId, emailSent: await sendInvitation(ctx, email) };
    }),

  /** La página de la invitación (FLUJO §4): con sesión o sin ella; el id del enlace es la llave. */
  preview: procedure.input(z.strictObject({ invitationId: id })).query(async ({ ctx, input }) => {
    // Antes de leer nada: contesta a cualquiera, así que el cupo es por IP.
    await ctx.limitPublicRead();
    const session = await ctx.session(true);
    return previewInvitation(ctx.services.db, {
      actor:
        session === null
          ? null
          : {
              via: "session",
              userId: session.userId,
              activeWorkspaceId: session.activeWorkspaceId,
            },
      invitationId: input.invitationId,
    });
  }),

  accept: freshSessionProcedure
    .input(z.strictObject({ invitationId: id }))
    .mutation(({ ctx, input }) =>
      acceptInvitation(ctx.services.db, { actor: ctx.actor, ...input }),
    ),
});
