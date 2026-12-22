import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { eventState, expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { session } from "../../../test/invitations";
import { tags, taskTags } from "../../db/schema/work";
import { Forbidden, NotFound } from "../../errors";
import { addTag } from "./add-tag";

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
      { workspaceId: world.workspaces.otr, name: "Ajeno" },
    ])
    .returning({ id: tags.id });
  urgente = rows[0]!.id;
  ajeno = rows[1]!.id;
});
afterAll(() => db.close());

describe("añadir tag", () => {
  test("lo añade quien edita la tarea; repetirlo no emite", async () => {
    const taskId = world.work.tasks.portada.id;
    await expectEmits(db, addTag, { actor: session(world.people.member), taskId, tagId: urgente }, [
      "task.tag_added",
    ]);
    const before = await eventState(db);
    await addTag(db, { actor: session(world.people.member), taskId, tagId: urgente });
    expect(await eventState(db)).toEqual(before);
    expect(await db.select().from(taskTags).where(eq(taskTags.taskId, taskId))).toHaveLength(1);
  });

  test("un guest solo usa los tags que ve: los de tareas que puede leer", async () => {
    const [oculto] = await db
      .insert(tags)
      .values({ workspaceId: world.workspaces.foc, name: "Solo de Interno" })
      .returning({ id: tags.id });
    // Solo lo lleva una tarea de «Interno», que guestEdit no ve.
    await addTag(db, {
      actor: session(world.people.owner),
      taskId: world.work.tasks.nomina.id,
      tagId: oculto!.id,
    });
    const guest = session(world.people.guestEdit);
    const before = await eventState(db);
    await expect(
      addTag(db, { actor: guest, taskId: world.work.tasks.texto.id, tagId: oculto!.id }),
    ).rejects.toBeInstanceOf(NotFound);
    expect(await eventState(db)).toEqual(before);
    // «Urgente» lo lleva «Portada», que sí ve: puede ponerlo en «Texto».
    await addTag(db, { actor: guest, taskId: world.work.tasks.texto.id, tagId: urgente });
  });

  test("un tag de otro workspace o inventado no existe; un guest de solo lectura, 403", async () => {
    const taskId = world.work.tasks.texto.id;
    for (const tagId of [ajeno, crypto.randomUUID(), "x"]) {
      await expect(
        addTag(db, { actor: session(world.people.owner), taskId, tagId }),
      ).rejects.toBeInstanceOf(NotFound);
    }
    await expect(
      addTag(db, { actor: session(world.people.guestView), taskId, tagId: urgente }),
    ).rejects.toBeInstanceOf(Forbidden);
  });
});
