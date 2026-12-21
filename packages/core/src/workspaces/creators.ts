// Quién puede crear workspaces (PRD §6.2, DP-01): una persona con sesión, verificada y de la lista
// permitida de la instancia. Para el resto la opción no existe: 404, también al sugerir clave, que
// si no diría qué claves están ocupadas.
import { eq } from "drizzle-orm";
import type { Actor } from "../auth/can";
import type { Tx } from "../db/client";
import { user } from "../db/schema/auth";
import { NotFound } from "../errors";

/** Cuenta que puede crear workspaces, o `null` si la opción no existe para este actor. */
export async function workspaceCreator(
  tx: Tx,
  actor: Actor,
  signupEmails: readonly string[],
): Promise<string | null> {
  if (actor.via !== "session") return null;
  const [account] = await tx
    .select({ email: user.email, verified: user.emailVerified })
    .from(user)
    .where(eq(user.id, actor.userId));
  const allowed = new Set(signupEmails.map((email) => email.trim().toLowerCase()));
  if (account === undefined || !account.verified || !allowed.has(account.email.toLowerCase())) {
    return null;
  }
  return actor.userId;
}

export async function assertCanCreateWorkspaces(
  tx: Tx,
  actor: Actor,
  signupEmails: readonly string[],
): Promise<string> {
  const creator = await workspaceCreator(tx, actor, signupEmails);
  if (creator === null) throw new NotFound("workspace.create");
  return creator;
}
