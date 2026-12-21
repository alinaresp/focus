// Clave sugerida al escribir el nombre de un workspace nuevo (FLUJO §2): la primera candidata libre.
import { inArray } from "drizzle-orm";
import type { Actor } from "../../auth/can";
import { organization } from "../../db/schema/auth";
import { Forbidden } from "../../errors";
import { keyCandidates } from "../../workspaces/naming";
import { readUseCase } from "../define";

export const suggestWorkspaceKey = readUseCase(
  "workspaces.suggestKey",
  async (tx, input: { actor: Actor; name: string }): Promise<{ key: string | null }> => {
    if (input.actor.via !== "session") throw new Forbidden("account", "workspace.create");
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
