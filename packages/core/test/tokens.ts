// Un token personal como lo crea la web: con la sesión que lo pide, abierta para el caso.
import { sql } from "drizzle-orm";
import type { Actor } from "../src/auth/can";
import type { Db } from "../src/db/client";
import { session } from "../src/db/schema/auth";
import { createToken } from "../src/tokens/tokens";
import type { NewTokenInput } from "../src/tokens/values";

export async function openSession(db: Db, userId: string): Promise<string> {
  const [row] = await db
    .insert(session)
    .values({ userId, token: crypto.randomUUID(), expiresAt: sql`now() + interval '1 day'` })
    .returning({ id: session.id });
  return row!.id;
}

export async function issueToken(db: Db, input: { actor: Actor } & NewTokenInput) {
  if (input.actor.via !== "session") throw new Error("un token lo crea una sesión");
  return createToken(db, { ...input, sessionId: await openSession(db, input.actor.userId) });
}
