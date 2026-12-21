import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTestDb, type TestDb } from "../../../test/db";
import { createWorld, type World } from "../../../test/fixtures/world";
import { Forbidden } from "../../errors";
import { keyCandidates } from "../../workspaces/naming";
import { suggestWorkspaceKey } from "./suggest-key";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(async () => {
  await db.close();
});

const session = (userId: string) => ({ via: "session" as const, userId, activeWorkspaceId: null });

describe("clave sugerida", () => {
  test("iniciales si hay varias palabras; primeras letras si no; sin acentos", () => {
    expect(keyCandidates("Estudio Ángel")[0]).toBe("EA");
    expect(keyCandidates("Ñandú")[0]).toBe("NAN");
    expect(keyCandidates("!!!")[0]).toBe("WS");
    for (const key of keyCandidates("Mi Gran Estudio de Diseño Gráfico Extra")) {
      expect(key).toMatch(/^[A-Z]{2,5}$/);
    }
  });

  test("salta las claves ocupadas", async () => {
    // FOC y OTR existen en el mundo: «Foco» sugiere la siguiente libre.
    const { key } = await suggestWorkspaceKey(db, {
      actor: session(world.people.owner),
      name: "Foco",
    });
    expect(key).not.toBe("FOC");
    expect(key).toMatch(/^[A-Z]{2,5}$/);
  });

  test("solo con sesión", async () => {
    const token = {
      via: "token" as const,
      userId: world.people.owner,
      activeWorkspaceId: null,
      scopes: ["read", "write"] as const,
      tokenId: crypto.randomUUID(),
      client: "cli" as const,
    };
    await expect(suggestWorkspaceKey(db, { actor: token, name: "X" })).rejects.toBeInstanceOf(
      Forbidden,
    );
  });
});
