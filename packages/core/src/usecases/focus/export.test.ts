import { afterAll, beforeAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { createWorld, type World } from "../../../test/fixtures/world";
import { addSession } from "../../../test/focus";
import { session } from "../../../test/invitations";
import { user } from "../../db/schema/auth";
import { tasks } from "../../db/schema/work";
import { getTask } from "../tasks/get";
import { exportFocus } from "./export";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

test("adv.csv.formula-injection: una fila por sesión, en la zona de la cuenta y sin fórmulas", async () => {
  const me = world.people.member;
  const actor = session(me);
  const { portada } = world.work.tasks;
  await db.update(user).set({ timezone: "America/New_York" }).where(eq(user.id, me));
  await db.update(tasks).set({ title: '=1+1,"x"' }).where(eq(tasks.id, portada.id));
  await addSession(db, me, { at: "2026-01-05T03:30:00Z", minutes: 25, taskId: portada.id });
  await addSession(db, me, { at: "2026-01-05T15:00:00Z", minutes: 0.5 });
  await addSession(db, me, { at: "2026-01-05T16:00:00Z", minutes: 5, kind: "break" });
  const { key } = await getTask(db, { actor, taskId: portada.id });
  const { filename, csv } = await exportFocus(db, { actor, from: "2026-01-04", to: "2026-01-05" });
  expect(filename).toBe("foco-2026-01-04-2026-01-05.csv");
  const [header, first, second, end] = csv.split("\r\n");
  expect(header).toBe("fecha,inicio,minutos,segundos,workspace,tarea,título");
  expect(first).toMatch(/^2026-01-04,22:30,25\.00,1500\.000,"[^"]+",/);
  expect(first).toEndWith(`,"${key}","'=1+1,""x"""`);
  expect(second).toBe('2026-01-05,10:00,0.50,30.000,"","",""');
  expect(end).toBe("");
});
