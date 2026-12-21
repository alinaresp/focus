// ¿Puede esta persona crear workspaces? (PRD §6.2, DP-01). Para quien no, /w/nuevo responde 404 y
// la opción no aparece. No dice nada más: ni qué claves ni qué direcciones existen.
import type { Actor } from "../../auth/can";
import { workspaceCreator } from "../../workspaces/creators";
import { readUseCase } from "../define";

export const canCreateWorkspace = readUseCase(
  "workspaces.canCreate",
  async (
    tx,
    input: { actor: Actor; signupEmails: readonly string[] },
  ): Promise<{ allowed: boolean }> => ({
    allowed: (await workspaceCreator(tx, input.actor, input.signupEmails)) !== null,
  }),
);
