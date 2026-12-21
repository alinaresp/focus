// Crear un workspace (PRD §6.2, FLUJO §2): solo con sesión y solo cuentas verificadas de la lista
// permitida. El creador queda como owner. No toca la sesión: la web fija el activo con `set-active`
// (TRD H4), que reescribe la cookie cacheada.
import { eq, like } from "drizzle-orm";
import type { Actor } from "../../auth/can";
import { member, organization, user } from "../../db/schema/auth";
import { Conflict, Invalid, NotFound } from "../../errors";
import { eventActor } from "../../events/actor";
import { workspaceKey, workspaceName } from "../../schemas/workspace";
import { baseSlug, freeSlug, slugPrefix } from "../../workspaces/naming";
import { writeUseCase } from "../define";

const UNIQUE_VIOLATION = "23505";

function uniqueViolation(error: unknown): string | undefined {
  let current: unknown = error;
  while (current instanceof Error) {
    const { code, constraint } = current as { code?: unknown; constraint?: unknown };
    if (code === UNIQUE_VIOLATION) return typeof constraint === "string" ? constraint : "";
    current = current.cause;
  }
  return undefined;
}

export const createWorkspace = writeUseCase(
  "workspaces.create",
  async (
    { tx, emit },
    input: { actor: Actor; signupEmails: readonly string[]; name: string; key: string },
  ): Promise<{ workspaceId: string; key: string; slug: string }> => {
    const { actor } = input;
    // Para quien no puede crear, la opción no existe: 404, como la ruta /w/nuevo (PRD §6.2).
    if (actor.via !== "session") throw new NotFound("workspace.create");
    const [account] = await tx
      .select({ email: user.email, verified: user.emailVerified })
      .from(user)
      .where(eq(user.id, actor.userId));
    const allowed = new Set(input.signupEmails.map((email) => email.trim().toLowerCase()));
    if (account === undefined || !account.verified || !allowed.has(account.email.toLowerCase())) {
      throw new NotFound("workspace.create");
    }

    const name = workspaceName.safeParse(input.name);
    if (!name.success) throw new Invalid("name_invalid", ["name"]);
    const key = workspaceKey.safeParse(input.key);
    if (!key.success) throw new Invalid("key_invalid", ["key"]);

    const base = baseSlug(name.data);
    const taken = new Set(
      (
        await tx
          .select({ slug: organization.slug })
          .from(organization)
          .where(like(organization.slug, `${slugPrefix(base)}%`))
      ).map((row) => row.slug),
    );
    const slug = freeSlug(base, taken);

    // En un savepoint: si otra transacción se lleva la clave o el slug a la vez, el índice único lo
    // dice y la respuesta es un conflicto, no un error interno.
    let workspaceId: string;
    try {
      workspaceId = await tx.transaction(async (savepoint) => {
        const [row] = await savepoint
          .insert(organization)
          .values({ name: name.data, slug, key: key.data })
          .returning({ id: organization.id });
        return row!.id;
      });
    } catch (error) {
      const constraint = uniqueViolation(error);
      if (constraint === undefined) throw error;
      throw new Conflict(constraint.includes("slug") ? "slug_taken" : "key_taken");
    }
    await tx
      .insert(member)
      .values({ organizationId: workspaceId, userId: actor.userId, role: "owner" });
    await emit({
      type: "workspace.created",
      workspaceId,
      actor: eventActor(actor),
      payload: { key: key.data, name: name.data },
    });
    return { workspaceId, key: key.data, slug };
  },
);
