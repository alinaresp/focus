// Ayudas de los tests de invitaciones y personas: actores, cuentas nuevas y recuento de lo que una
// aceptación crea (para comprobar que un fallo no deja nada).
import { and, count, eq, sql } from "drizzle-orm";
import type { Actor } from "../src/auth/can";
import { invitation, member, user } from "../src/db/schema/auth";
import { grants } from "../src/db/schema/grants";
import { events } from "../src/db/schema/events";
import type { TestDb } from "./db";

export const session = (userId: string): Actor => ({
  via: "session",
  userId,
  activeWorkspaceId: null,
});

export const token = (userId: string): Actor => ({
  via: "token",
  userId,
  activeWorkspaceId: null,
  scopes: ["read", "write", "pomodoro"],
  tokenId: "0190a000-0000-7000-8000-0000000000ff",
  client: "cli",
});

let counter = 0;

/** Cuenta verificada nueva, con un email único. */
export async function newAccount(db: TestDb, prefix = "nueva") {
  counter += 1;
  const handle = `${prefix}_${counter}`;
  const email = `${handle}@foco.test`;
  const [row] = await db
    .insert(user)
    .values({ name: `Nueva ${counter}`, email, handle, emailVerified: true })
    .returning({ id: user.id });
  return { id: row!.id, email };
}

/** Lo que una aceptación puede dejar escrito para esa cuenta en ese workspace. */
export async function footprint(db: TestDb, workspaceId: string, userId: string) {
  const [members] = await db
    .select({ n: count() })
    .from(member)
    .where(and(eq(member.organizationId, workspaceId), eq(member.userId, userId)));
  const [granted] = await db
    .select({ n: count() })
    .from(grants)
    .where(and(eq(grants.workspaceId, workspaceId), eq(grants.userId, userId)));
  const [emitted] = await db
    .select({ n: count() })
    .from(events)
    .where(sql`${events.payload}->>'userId' = ${userId}`);
  return { members: members!.n, grants: granted!.n, events: emitted!.n };
}

export async function statusOf(db: TestDb, invitationId: string) {
  const [row] = await db
    .select({ status: invitation.status })
    .from(invitation)
    .where(eq(invitation.id, invitationId));
  return row?.status;
}
