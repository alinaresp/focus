// Clave sugerida al escribir el nombre de un workspace nuevo (FLUJO §2): la primera candidata libre,
// y la dirección que tendría (la que `create` elegiría ahora; puede cambiar si otro se adelanta).
// Solo para quien puede crear workspaces: al resto no le dice qué claves están ocupadas.
import { inArray, like } from "drizzle-orm";
import type { Actor } from "../../auth/can";
import { organization } from "../../db/schema/auth";
import { assertCanCreateWorkspaces } from "../../workspaces/creators";
import { baseSlug, freeSlug, keyCandidates, slugPrefix } from "../../workspaces/naming";
import { readUseCase } from "../define";

export const suggestWorkspaceKey = readUseCase(
  "workspaces.suggestKey",
  async (
    tx,
    input: { actor: Actor; signupEmails: readonly string[]; name: string },
  ): Promise<{ key: string | null; slug: string }> => {
    await assertCanCreateWorkspaces(tx, input.actor, input.signupEmails);
    const candidates = keyCandidates(input.name);
    const taken = new Set(
      (
        await tx
          .select({ key: organization.key })
          .from(organization)
          .where(inArray(organization.key, candidates))
      ).map((row) => row.key),
    );
    const base = baseSlug(input.name);
    const slugs = new Set(
      (
        await tx
          .select({ slug: organization.slug })
          .from(organization)
          .where(like(organization.slug, `${slugPrefix(base)}%`))
      ).map((row) => row.slug),
    );
    return { key: candidates.find((key) => !taken.has(key)) ?? null, slug: freeSlug(base, slugs) };
  },
);
