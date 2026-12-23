// events.process: en F0 solo relee y valida el evento del job (TRD §7, punto 4).
import { afterAll, beforeAll, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { emit } from "../../events/emit";
import { processEvent } from "./process";

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(async () => {
  await db.close();
});

test("un evento confirmado y válido se procesa", async () => {
  const { id } = await db.transaction((tx) =>
    emit(tx, {
      type: "workspace.deleted",
      workspaceId: null,
      actor: { userId: crypto.randomUUID(), client: "web" },
      payload: { workspaceId: crypto.randomUUID(), key: "PRO", memberIds: [] },
    }),
  );
  expect(await processEvent(db, { eventId: id })).toBe("processed");
});

test("un evento inexistente o que no valida se salta", async () => {
  expect(await processEvent(db, { eventId: crypto.randomUUID() })).toBe("skipped");
  const result = (await db.execute(
    sql`INSERT INTO events (type, actor_id, actor_client, payload) VALUES ('pomodoro.desconocido', uuidv7(), 'system', '{}')
        RETURNING id`,
  )) as unknown as { rows: { id: string }[] };
  expect(await processEvent(db, { eventId: result.rows[0]!.id })).toBe("skipped");
});
