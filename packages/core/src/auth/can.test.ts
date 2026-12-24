// Tests de `can()` y `authorize()` (TRD §6, PRD §5) sobre el mundo estándar. Proyectos y tareas aún
// no existen (F1): los recursos son de prueba, con los ids a los que apuntan los grants del mundo.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import * as fc from "fast-check";
import { createTestDb, type TestDb } from "../../test/db";
import { createWorld, type World, type WorldPerson } from "../../test/fixtures/world";
import type { Tx } from "../db/client";
import { member, organization, user } from "../db/schema/auth";
import { grants } from "../db/schema/grants";
import { Forbidden, NotFound } from "../errors";
import { ACTIONS, authorize, can, type Action, type Actor, type ResolvedResource } from "./can";
import { type Scope, SCOPES } from "../tokens/values";
import { resolveWorkspace } from "./resolve";

let db: TestDb;
let world: World;
let guestNone: string;
let r: ReturnType<typeof resources>;
const tx = () => db as unknown as Tx;

const OTHER_PROJECT = "0190a000-0000-7000-8000-0000000000a1";
const OTHER_TASK = "0190a000-0000-7000-8000-0000000000a2";
const SUBTASK = "0190a000-0000-7000-8000-0000000000a3";

function resources(w: World) {
  const foc = w.workspaces.foc;
  return {
    workspace: { kind: "workspace", workspaceId: foc },
    project: { kind: "project", workspaceId: foc, projectId: w.resources.project },
    taskInProject: {
      kind: "task",
      workspaceId: foc,
      projectId: w.resources.project,
      taskId: w.resources.task,
      parentTaskId: null,
    },
    subtask: {
      kind: "task",
      workspaceId: foc,
      projectId: w.resources.project,
      taskId: SUBTASK,
      parentTaskId: w.resources.task,
    },
    otherProject: { kind: "project", workspaceId: foc, projectId: OTHER_PROJECT },
    taskInOtherProject: {
      kind: "task",
      workspaceId: foc,
      projectId: OTHER_PROJECT,
      taskId: OTHER_TASK,
      parentTaskId: null,
    },
    otr: { kind: "workspace", workspaceId: w.workspaces.otr },
    account: { kind: "account" },
  } satisfies Record<string, ResolvedResource>;
}

const session = (userId: string): Actor => ({ via: "session", userId, activeWorkspaceId: null });
const token = (userId: string, scopes: Scope[]): Actor => ({
  via: "token",
  userId,
  activeWorkspaceId: null,
  scopes,
  tokenId: "0190a000-0000-7000-8000-0000000000f1",
  client: "cli",
});
const as = (person: WorldPerson) => session(world.people[person]);

beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
  r = resources(world);
  // Un guest de FOC sin ningún grant.
  const [row] = await db
    .insert(user)
    .values({ name: "guest", email: "guest_none@foco.test", handle: "guest_none" })
    .returning({ id: user.id });
  guestNone = row!.id;
  await db
    .insert(member)
    .values({ organizationId: world.workspaces.foc, userId: guestNone, role: "guest" });
});
afterAll(() => db.close());

const WORKSPACE_RESOURCES = ["workspace", "project", "taskInProject", "subtask"] as const;
const ACCOUNT_ONLY = new Set<Action>(["tokens.manage", "pomodoro.use"]);

/** Ejecuta `run` en una transacción que siempre se deshace. */
async function inRollback(run: (t: Tx) => Promise<void>) {
  await db
    .transaction(async (t) => {
      await run(t as unknown as Tx);
      t.rollback();
    })
    .catch((error: unknown) => {
      if (!(error instanceof Error) || error.message !== "Rollback") throw error;
    });
}

describe("can.owner-allows-everything", () => {
  for (const action of ACTIONS.filter((a) => !ACCOUNT_ONLY.has(a))) {
    test(`owner: ${action}`, async () => {
      for (const key of WORKSPACE_RESOURCES) {
        expect(await can(tx(), as("owner"), action, r[key])).toBe(true);
      }
    });
  }
});

describe("can.admin-cannot-delete-workspace", () => {
  test("admin no borra el workspace ni transfiere la propiedad: Forbidden", async () => {
    for (const action of ["workspace.delete", "workspace.transfer"] as const) {
      expect(await can(tx(), as("admin"), action, r.workspace)).toBe(false);
      await expect(authorize(tx(), as("admin"), action, r.workspace)).rejects.toBeInstanceOf(
        Forbidden,
      );
    }
  });

  test("admin sí gestiona miembros, estructura, automatizaciones, moderación y purga", async () => {
    for (const action of [
      "workspace.manage",
      "members.manage",
      "structure.manage",
      "automation.manage",
      "comment.moderate",
      "task.purge",
    ] as const) {
      expect(await can(tx(), as("admin"), action, r.workspace)).toBe(true);
    }
  });
});

describe("can.member-reads-and-writes-but-not-manages", () => {
  test("member lee y escribe proyectos y tareas, y crea estructura", async () => {
    for (const action of [
      "project.read",
      "project.write",
      "task.read",
      "task.comment",
      "task.write",
      "structure.create",
      "workspace.subscribe",
      "workspace.activity",
    ] as const) {
      expect(await can(tx(), as("member"), action, r.taskInOtherProject)).toBe(true);
    }
  });

  test("member no invita, no cambia roles ni gestiona grants, estructura o el workspace", async () => {
    for (const action of [
      "members.manage",
      "structure.manage",
      "workspace.manage",
      "workspace.delete",
      "workspace.transfer",
      "task.purge",
      "comment.moderate",
      "automation.manage",
    ] as const) {
      expect(await can(tx(), as("member"), action, r.workspace)).toBe(false);
      await expect(authorize(tx(), as("member"), action, r.workspace)).rejects.toBeInstanceOf(
        Forbidden,
      );
    }
  });
});

describe("can.member-sees-handles-not-emails", () => {
  test("member lista personas (nombre, handle y avatar), pero no gestiona: emails y roles no", async () => {
    expect(await can(tx(), as("member"), "members.list", r.workspace)).toBe(true);
    expect(await can(tx(), as("member"), "members.manage", r.workspace)).toBe(false);
  });

  test("un guest no lista las personas del workspace", async () => {
    for (const guest of ["guestView", "guestComment", "guestEdit"] as const) {
      expect(await can(tx(), as(guest), "members.list", r.workspace)).toBe(false);
    }
  });
});

describe("can.guest-without-grant-denied", () => {
  test("un guest sin grant no ve proyectos ni tareas: NotFound", async () => {
    const actor = session(guestNone);
    for (const key of ["project", "taskInProject", "subtask", "otherProject"] as const) {
      for (const action of [
        "project.read",
        "task.read",
        "task.write",
        "resource.people",
      ] as const) {
        expect(await can(tx(), actor, action, r[key])).toBe(false);
      }
      await expect(authorize(tx(), actor, "task.write", r[key])).rejects.toBeInstanceOf(NotFound);
    }
  });

  test("un guest sí ve el workspace al que pertenece, pero nada de su contenido", async () => {
    const actor = session(guestNone);
    expect(await can(tx(), actor, "workspace.read", r.workspace)).toBe(true);
    for (const action of ["workspace.subscribe", "workspace.activity", "members.list"] as const) {
      expect(await can(tx(), actor, action, r.workspace)).toBe(false);
    }
  });

  test("al guest, el canal y la bitácora del workspace no existen: NotFound, no Forbidden", async () => {
    // ws.guest-cannot-sub-workspace-channel: un Forbidden le confirmaría que el canal existe.
    for (const action of ["workspace.subscribe", "workspace.activity"] as const) {
      await expect(authorize(tx(), as("guestEdit"), action, r.workspace)).rejects.toBeInstanceOf(
        NotFound,
      );
    }
    // Lo demás que puede ver sigue respondiendo Forbidden.
    await expect(
      authorize(tx(), as("guestEdit"), "members.list", r.workspace),
    ).rejects.toBeInstanceOf(Forbidden);
  });

  test("un guest con grant de un proyecto no ve otro proyecto", async () => {
    expect(await can(tx(), as("guestEdit"), "project.read", r.otherProject)).toBe(false);
    await expect(
      authorize(tx(), as("guestEdit"), "task.read", r.taskInOtherProject),
    ).rejects.toBeInstanceOf(NotFound);
  });
});

describe("can.no-membership-denied-even-with-grant", () => {
  test("un grant huérfano, sin membresía en el workspace, no da acceso", async () => {
    await inRollback(async (t) => {
      await t.insert(grants).values({
        userId: world.people.outsider,
        workspaceId: world.workspaces.foc,
        resourceType: "project",
        resourceId: world.resources.project,
        level: "edit",
      });
      const actor = as("outsider");
      for (const action of ["project.read", "task.read", "task.write", "workspace.read"] as const) {
        expect(await can(t, actor, action, r.taskInProject)).toBe(false);
      }
      await expect(authorize(t, actor, "task.read", r.taskInProject)).rejects.toBeInstanceOf(
        NotFound,
      );
    });
  });

  test("ser owner de OTR no da nada en FOC, ni FOC en OTR", async () => {
    expect(await can(tx(), as("outsider"), "workspace.read", r.workspace)).toBe(false);
    expect(await can(tx(), as("owner"), "workspace.read", r.otr)).toBe(false);
  });
});

describe("can.deleted-membership-revokes-immediately", () => {
  test("tras quitar la membresía, la siguiente comprobación ya deniega", async () => {
    await inRollback(async (t) => {
      const actor = as("guestView");
      expect(await can(t, actor, "task.read", r.taskInProject)).toBe(true);
      await t
        .delete(member)
        .where(
          and(
            eq(member.organizationId, world.workspaces.foc),
            eq(member.userId, world.people.guestView),
          ),
        );
      expect(await can(t, actor, "task.read", r.taskInProject)).toBe(false);
      expect(await can(t, actor, "workspace.read", r.workspace)).toBe(false);
    });
  });

  test("tras quitar el grant, también", async () => {
    await inRollback(async (t) => {
      const actor = as("guestEdit");
      expect(await can(t, actor, "task.write", r.taskInProject)).toBe(true);
      await t.delete(grants).where(eq(grants.userId, world.people.guestEdit));
      expect(await can(t, actor, "task.write", r.taskInProject)).toBe(false);
    });
  });

  test("tras degradar a un member a guest, pierde lo que no le da un grant", async () => {
    await inRollback(async (t) => {
      const actor = as("member");
      expect(await can(t, actor, "task.write", r.taskInOtherProject)).toBe(true);
      await t.update(member).set({ role: "guest" }).where(eq(member.userId, world.people.member));
      expect(await can(t, actor, "task.write", r.taskInOtherProject)).toBe(false);
    });
  });
});

describe("grants de guest sobre recursos de prueba (F1 los repite con tareas reales)", () => {
  test("view de proyecto: lee el proyecto y sus tareas, no escribe ni comenta", async () => {
    const actor = as("guestView");
    expect(await can(tx(), actor, "project.read", r.project)).toBe(true);
    expect(await can(tx(), actor, "task.read", r.subtask)).toBe(true);
    expect(await can(tx(), actor, "task.comment", r.taskInProject)).toBe(false);
    await expect(authorize(tx(), actor, "task.write", r.taskInProject)).rejects.toBeInstanceOf(
      Forbidden,
    );
  });

  test("edit de proyecto: escribe tareas y el proyecto, pero no estructura ni accesos", async () => {
    const actor = as("guestEdit");
    expect(await can(tx(), actor, "task.write", r.taskInProject)).toBe(true);
    expect(await can(tx(), actor, "project.write", r.project)).toBe(true);
    for (const action of ["structure.create", "structure.manage", "members.manage"] as const) {
      expect(await can(tx(), actor, action, r.project)).toBe(false);
      expect(await can(tx(), actor, action, r.workspace)).toBe(false);
    }
  });

  test("comment de tarea: cubre la tarea y sus subtareas, pero no el proyecto ni otras tareas", async () => {
    const actor = as("guestComment");
    expect(await can(tx(), actor, "task.comment", r.taskInProject)).toBe(true);
    expect(await can(tx(), actor, "task.comment", r.subtask)).toBe(true);
    expect(await can(tx(), actor, "task.write", r.taskInProject)).toBe(false);
    expect(await can(tx(), actor, "project.read", r.project)).toBe(false);
    expect(await can(tx(), actor, "task.read", r.taskInOtherProject)).toBe(false);
    // Tampoco cuando la acción de proyecto llega con la tarea como recurso.
    expect(await can(tx(), actor, "project.read", r.taskInProject)).toBe(false);
    expect(await can(tx(), actor, "project.read", r.subtask)).toBe(false);
    // Y sin ver el proyecto, la respuesta es NotFound, no Forbidden.
    for (const action of ["project.read", "project.write"] as const) {
      await expect(authorize(tx(), actor, action, r.taskInProject)).rejects.toBeInstanceOf(
        NotFound,
      );
    }
  });

  test("los grants se suman: view de tarea no quita el edit del proyecto", async () => {
    await inRollback(async (t) => {
      await t.insert(grants).values({
        userId: world.people.guestEdit,
        workspaceId: world.workspaces.foc,
        resourceType: "task",
        resourceId: world.resources.task,
        level: "view",
      });
      expect(await can(t, as("guestEdit"), "task.write", r.taskInProject)).toBe(true);
    });
  });

  test("un grant que apunta a un recurso de otro workspace se ignora", async () => {
    await inRollback(async (t) => {
      // OTR acepta a guestView como guest; su grant de FOC no le sirve allí, ni uno de OTR en FOC.
      await t.insert(member).values({
        organizationId: world.workspaces.otr,
        userId: world.people.guestView,
        role: "guest",
      });
      const inOtr: ResolvedResource = {
        kind: "project",
        workspaceId: world.workspaces.otr,
        projectId: world.resources.project,
      };
      expect(await can(t, as("guestView"), "project.read", inOtr)).toBe(false);
      await t.insert(grants).values({
        userId: guestNone,
        workspaceId: world.workspaces.otr,
        resourceType: "project",
        resourceId: OTHER_PROJECT,
        level: "edit",
      });
      expect(await can(t, session(guestNone), "project.read", r.otherProject)).toBe(false);
    });
  });
});

describe("tokens y actores especiales", () => {
  test("un token sin el scope de la acción no la hace, aunque la cuenta pueda", async () => {
    const owner = world.people.owner;
    expect(await can(tx(), token(owner, ["read"]), "task.write", r.taskInProject)).toBe(false);
    expect(await can(tx(), token(owner, ["write"]), "task.read", r.taskInProject)).toBe(false);
    expect(await can(tx(), token(owner, ["read", "write"]), "task.write", r.taskInProject)).toBe(
      true,
    );
  });

  test("ningún token administra, purga ni gestiona tokens, ni con todos los scopes", async () => {
    const actor = token(world.people.owner, [...SCOPES]);
    for (const action of [
      "workspace.manage",
      "workspace.delete",
      "workspace.transfer",
      "members.manage",
      "structure.manage",
      "task.purge",
      "comment.moderate",
      "automation.manage",
    ] as const) {
      expect(await can(tx(), actor, action, r.workspace)).toBe(false);
    }
    expect(await can(tx(), actor, "tokens.manage", r.account)).toBe(false);
    expect(await can(tx(), session(world.people.owner), "tokens.manage", r.account)).toBe(true);
  });

  test("pomodoro.use: cualquier cuenta por sesión, y con token solo con el scope pomodoro", async () => {
    expect(await can(tx(), session(guestNone), "pomodoro.use", r.account)).toBe(true);
    expect(await can(tx(), token(guestNone, ["read", "write"]), "pomodoro.use", r.account)).toBe(
      false,
    );
    expect(await can(tx(), token(guestNone, ["pomodoro"]), "pomodoro.use", r.account)).toBe(true);
  });

  test("system salta can; una automatización solo actúa en su workspace", async () => {
    expect(await can(tx(), { via: "system" }, "task.purge", r.taskInProject)).toBe(true);
    const automation = (workspaceId: string): Actor => ({
      via: "automation",
      userId: world.people.member,
      workspaceId,
      automationId: "0190a000-0000-7000-8000-0000000000e1",
    });
    expect(await can(tx(), automation(world.workspaces.foc), "task.write", r.taskInProject)).toBe(
      true,
    );
    expect(await can(tx(), automation(world.workspaces.otr), "task.write", r.taskInProject)).toBe(
      false,
    );
    expect(await can(tx(), automation(world.workspaces.foc), "members.manage", r.workspace)).toBe(
      false,
    );
    for (const action of ["pomodoro.use", "tokens.manage"] as const) {
      expect(await can(tx(), automation(world.workspaces.foc), action, r.account)).toBe(false);
    }
  });
});

describe("can.property-no-action-without-membership", () => {
  test("propiedad: actores, recursos y acciones al azar; sin membresía nunca se permite", async () => {
    const everyone = [...Object.keys(world.people), "guestNone"];
    const idOf = (name: string) =>
      name === "guestNone" ? guestNone : world.people[name as WorldPerson];
    const resourceKeys = Object.keys(r).filter((k) => k !== "account") as (keyof typeof r)[];

    await fc.assert(
      fc.property(
        fc.constantFrom(...everyone),
        fc.constantFrom(...ACTIONS),
        fc.constantFrom(...resourceKeys),
        fc.oneof(fc.constant(null), fc.subarray([...SCOPES], { minLength: 0 })),
        fc.boolean(),
        async (person, action, key, scopes, otherWorkspace) => {
          const base = r[key] as Exclude<ResolvedResource, { kind: "account" }>;
          // Mismo recurso en OTR, donde solo `outsider` es miembro.
          const resource = otherWorkspace ? { ...base, workspaceId: world.workspaces.otr } : base;
          const userId = idOf(person);
          const actor = scopes === null ? session(userId) : token(userId, scopes);
          const [membership] = await db
            .select()
            .from(member)
            .where(and(eq(member.organizationId, resource.workspaceId), eq(member.userId, userId)));
          const allowed = await can(tx(), actor, action, resource);
          if (membership === undefined) expect(allowed).toBe(false);
          if (!allowed) {
            await expect(authorize(tx(), actor, action, resource)).rejects.toBeInstanceOf(Error);
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  test("can.property-token-never-exceeds-session: un token nunca puede más que su cuenta", async () => {
    const people = [...Object.values(world.people), guestNone];
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...people),
        fc.constantFrom(...ACTIONS),
        fc.constantFrom(...(Object.keys(r) as (keyof typeof r)[])),
        fc.subarray([...SCOPES], { minLength: 0 }),
        async (userId, action, key, scopes) => {
          const byToken = await can(tx(), token(userId, scopes), action, r[key]);
          if (!byToken) return;
          expect(await can(tx(), session(userId), action, r[key])).toBe(true);
          expect(scopes.length).toBeGreaterThan(0);
        },
      ),
      { numRuns: 300 },
    );
  });

  test("la clave de otro workspace no cambia nada: FOC sigue sin ver OTR", async () => {
    const [otr] = await db
      .select({ id: organization.id })
      .from(organization)
      .where(eq(organization.key, "OTR"));
    expect(
      await can(tx(), as("owner"), "workspace.read", { kind: "workspace", workspaceId: otr!.id }),
    ).toBe(false);
  });
});

describe("resolución del recurso", () => {
  test("el workspace se resuelve desde la base; uno inexistente es NotFound", async () => {
    expect(await resolveWorkspace(tx(), world.workspaces.foc)).toEqual(r.workspace);
    await expect(
      resolveWorkspace(tx(), "0190a000-0000-7000-8000-0000000000ff"),
    ).rejects.toBeInstanceOf(NotFound);
  });
});
