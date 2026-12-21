// Clave sugerida al escribir el nombre de un workspace nuevo (FLUJO §2): la primera candidata libre.
// Solo para quien puede crear workspaces: al resto no le dice qué claves están ocupadas.
import { inArray } from "drizzle-orm";
import type { Actor } from "../../auth/can";
import { organization } from "../../db/schema/auth";
import { assertCanCreateWorkspaces } from "../../workspaces/creators";
import { keyCandidates } from "../../workspaces/naming";
import { readUseCase } from "../define";

export const suggestWorkspaceKey = readUseCase(
  "workspaces.suggestKey",
  async (
    tx,
    input: { actor: Actor; signupEmails: readonly string[]; name: string },
  ): Promise<{ key: string | null }> => {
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
    return { key: candidates.find((key) => !taken.has(key)) ?? null };
  },
);
