import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session, token } from "../../../test/invitations";
import type { Actor } from "../../auth/can";
import { tags } from "../../db/schema/work";
import { Conflict, Forbidden, NotFound } from "../../errors";
import { renameTag } from "./rename";

let db: TestDb;
let world: World;
let urgente: string;
let ajeno: string;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
  const rows = await db
    .insert(tags)
    .values([
      { workspaceId: world.workspaces.foc, name: "Urgente" },
      { workspaceId: world.workspaces.foc, name: "Bloqueado" },
      { workspaceId: world.workspaces.otr, name: "Ajeno" },
    ])
    .returning({ id: tags.id });
  urgente = rows[0]!.id;
  ajeno = rows[2]!.id;
});
afterAll(() => db.close());

const rename = (userId: string, tagId: string, name: string) =>
  renameTag(db, { actor: session(userId), tagId, name });

describe("renombrar tag", () => {
  test("un member lo renombra; al nombre de otro tag del workspace, no", async () => {
    await expectEmits(
      db,
      renameTag,
      { actor: session(world.people.member), tagId: urgente, name: "Prisa" },
      ["tag.renamed"],
    );
    await expect(rename(world.people.member, urgente, "bloqueado")).rejects.toBeInstanceOf(
      Conflict,
    );
    const [row] = await db.select({ name: tags.name }).from(tags).where(eq(tags.id, urgente));
    expect(row?.name).toBe("Prisa");
  });

  test("un guest no ve los tags del workspace (404); un token de lectura sí, sin cambiarlos (403)", async () => {
    for (const guest of ["guestView", "guestComment", "guestEdit"] as const) {
      await expect(rename(world.people[guest], urgente, "X")).rejects.toBeInstanceOf(NotFound);
    }
    await expect(
      renameTag(db, {
        actor: { ...token(world.people.member), scopes: ["read"] } as Actor,
        tagId: urgente,
        name: "X",
      }),
    ).rejects.toBeInstanceOf(Forbidden);
  });

  test("un tag de otro workspace o inventado no existe (404)", async () => {
    for (const tagId of [ajeno, crypto.randomUUID(), "x"]) {
      await expect(rename(world.people.owner, tagId, "X")).rejects.toBeInstanceOf(NotFound);
    }
  });
});
