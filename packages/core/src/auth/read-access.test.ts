// La regla de lectura por lotes decide lo mismo que `can()` para cada persona y cada recurso.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDb, type TestDb } from "../../test/db";
import { createWorld, type World } from "../../test/fixtures/world";
import { grants } from "../db/schema/grants";
import { can } from "./can";
import { loadReadAccess, type ReadableResource } from "./read-access";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
  // Un grant solo sobre una subtarea: no da su padre.
  await db.insert(grants).values({
    userId: world.people.guestComment,
    workspaceId: world.workspaces.foc,
    resourceType: "task",
    resourceId: world.work.tasks.anuncio.id,
    level: "view",
    grantedBy: world.people.owner,
  });
});
afterAll(async () => {
  await db.close();
});

test("coincide con can() en cada rol, grant y recurso", async () => {
  const { foc, otr } = world.workspaces;
  const { project } = world.resources;
  const { focProject, otrProject } = world.spare;
  const { portada, texto, boceto, anuncio, nomina, factura } = world.work.tasks;
  const task = (id: string, workspaceId: string, projectId: string, parent?: string) =>
    ({ kind: "task", workspaceId, projectId, taskId: id, parentTaskId: parent ?? null }) as const;
  const resources: ReadableResource[] = [
    { kind: "workspace", workspaceId: foc },
    { kind: "workspace", workspaceId: otr },
    { kind: "project", workspaceId: foc, projectId: project },
    { kind: "project", workspaceId: foc, projectId: focProject },
    { kind: "project", workspaceId: otr, projectId: otrProject },
    task(portada.id, foc, project),
    task(texto.id, foc, project),
    task(boceto.id, foc, project, portada.id),
    task(anuncio.id, foc, project),
    task(nomina.id, foc, focProject),
    task(factura.id, otr, otrProject),
  ];
  const people = Object.values(world.people);
  const access = await db.transaction((tx) => loadReadAccess(tx, people, [foc, otr]));
  const actions = { workspace: "workspace.subscribe", project: "project.read", task: "task.read" };
  let allowed = 0;
  for (const userId of people) {
    for (const resource of resources) {
      const expected = await db.transaction((tx) =>
        can(
          tx,
          { via: "session", userId, activeWorkspaceId: null },
          actions[resource.kind] as "task.read",
          resource,
        ),
      );
      if (expected) allowed++;
      expect([userId, resource, access.reads(userId, resource)]).toEqual([
        userId,
        resource,
        expected,
      ]);
    }
  }
  // Tres roles × 8 de FOC, dos guests de proyecto × 5, el de tareas × 3 y el de fuera × 3.
  expect(allowed).toBe(24 + 10 + 3 + 3);
});
