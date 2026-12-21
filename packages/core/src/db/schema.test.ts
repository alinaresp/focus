// auth.single-owner (a nivel de índice) y auth.handle-unique-case-insensitive, sobre la migración
// real aplicada en PGlite y el mundo estándar.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq, sql } from "drizzle-orm";
import { createTestDb, pgFailure, SQLSTATE, type PgFailure, type TestDb } from "../../test/db";
import { createWorld, type World } from "../../test/fixtures/world";
import { invitation, member, organization, user } from "./schema/auth";
import { grants } from "./schema/grants";

let db: TestDb;
let world: World;

beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

/** Ejecuta `run` en una transacción que siempre se deshace (cada caso parte del mundo) y devuelve
 * el error de Postgres que lanzó, o `undefined`. Un error que no es de Postgres hace fallar el test. */
async function failureOf(run: (tx: TestDb) => Promise<unknown>): Promise<PgFailure | undefined> {
  const rollback = new Error("rollback");
  return pgFailure(() =>
    db
      .transaction(async (tx) => {
        await run(tx as unknown as TestDb);
        throw rollback;
      })
      .catch((error: unknown) => {
        if (error !== rollback) throw error;
      }),
  );
}

/** Igual que `failureOf`, pero solo el código SQLSTATE. */
const rolledBack = async (run: (tx: TestDb) => Promise<unknown>) => (await failureOf(run))?.code;

const SINGLE_OWNER = { code: SQLSTATE.uniqueViolation, constraint: "member_single_owner" };

const newUser = (tx: TestDb, handle: string) =>
  tx
    .insert(user)
    .values({ name: handle, email: `${handle.toLowerCase()}-${Math.random()}@foco.test`, handle })
    .returning({ id: user.id });

describe("migración inicial", () => {
  test("se aplica desde cero y crea las tablas de identidad y acceso", async () => {
    const { rows } = await db.client.query<{ table_name: string }>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1",
    );
    expect(rows.map((r) => r.table_name)).toEqual(
      expect.arrayContaining([
        "account",
        "grants",
        "invitation",
        "member",
        "organization",
        "session",
        "user",
        "verification",
      ]),
    );
  });

  test("los ids son UUID v7 que pone la base", async () => {
    const [row] = await db.select({ id: user.id }).from(user).limit(1);
    expect(row!.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  test("el mundo estándar queda como describe TESTING-ADVERSARIAL §2", async () => {
    const roles = await db
      .select({ role: member.role })
      .from(member)
      .where(eq(member.organizationId, world.workspaces.foc));
    expect(roles.map((r) => r.role).sort()).toEqual([
      "admin",
      "guest",
      "guest",
      "guest",
      "member",
      "owner",
    ]);
    const outsider = await db
      .select()
      .from(member)
      .where(
        and(
          eq(member.userId, world.people.outsider),
          eq(member.organizationId, world.workspaces.foc),
        ),
      );
    expect(outsider).toHaveLength(0);
    const levels = await db
      .select({ level: grants.level, type: grants.resourceType })
      .from(grants)
      .orderBy(grants.level);
    expect(levels).toEqual([
      { level: "comment", type: "task" },
      { level: "edit", type: "project" },
      { level: "view", type: "project" },
    ]);
  });
});

describe("auth.single-owner", () => {
  test("insertar un segundo owner en el mismo workspace se rechaza", async () => {
    expect(
      await failureOf((tx) =>
        tx.insert(member).values({
          organizationId: world.workspaces.foc,
          userId: world.people.outsider,
          role: "owner",
        }),
      ),
    ).toEqual(SINGLE_OWNER);
  });

  test("ascender a owner a otra persona sin degradar al actual se rechaza", async () => {
    expect(
      await failureOf((tx) =>
        tx
          .update(member)
          .set({ role: "owner" })
          .where(
            and(
              eq(member.organizationId, world.workspaces.foc),
              eq(member.userId, world.people.admin),
            ),
          ),
      ),
    ).toEqual(SINGLE_OWNER);
  });

  test("ascender a todos a owner de golpe se rechaza", async () => {
    expect(
      await failureOf((tx) =>
        tx
          .update(member)
          .set({ role: "owner" })
          .where(eq(member.organizationId, world.workspaces.foc)),
      ),
    ).toEqual(SINGLE_OWNER);
  });

  test("dos transferencias con la misma lectura: la segunda choca con el índice", async () => {
    // Simulación de una lectura obsoleta en serie; la concurrencia real se prueba con el caso de uso
    // de transferencia (F0-T11). La primera transferencia degrada al owner y asciende al admin; la
    // segunda partía de la misma lectura: su degradación ya no encuentra owner y su ascenso dejaría dos.
    const foc = eq(member.organizationId, world.workspaces.foc);
    const promote = (tx: TestDb, userId: string) =>
      tx
        .update(member)
        .set({ role: "owner" })
        .where(and(foc, eq(member.userId, userId)))
        .returning({ id: member.id });
    const demote = (tx: TestDb, userId: string) =>
      tx
        .update(member)
        .set({ role: "admin" })
        .where(and(foc, eq(member.userId, userId), eq(member.role, "owner")))
        .returning({ id: member.id });
    expect(
      await failureOf(async (tx) => {
        expect(await demote(tx, world.people.owner)).toHaveLength(1);
        expect(await promote(tx, world.people.admin)).toHaveLength(1);
        const owners = await tx
          .select({ userId: member.userId })
          .from(member)
          .where(and(foc, eq(member.role, "owner")));
        expect(owners).toEqual([{ userId: world.people.admin }]);
        expect(await demote(tx, world.people.owner)).toHaveLength(0);
        await promote(tx, world.people.member);
      }),
    ).toEqual(SINGLE_OWNER);
  });

  test("un owner por workspace: el owner de OTR no impide el de FOC", async () => {
    const owners = await db
      .select({ ws: member.organizationId })
      .from(member)
      .where(eq(member.role, "owner"));
    expect(owners.map((o) => o.ws).sort()).toEqual(
      [world.workspaces.foc, world.workspaces.otr].sort(),
    );
  });

  test("un rol fuera de owner, admin, member y guest se rechaza", async () => {
    expect(
      await rolledBack((tx) =>
        tx.update(member).set({ role: "Owner" }).where(eq(member.userId, world.people.member)),
      ),
    ).toBe(SQLSTATE.checkViolation);
  });

  test("por invitación nunca se entra como owner", async () => {
    expect(
      await rolledBack((tx) =>
        tx.insert(invitation).values({
          organizationId: world.workspaces.foc,
          email: "nuevo@foco.test",
          role: "owner",
          expiresAt: sql`now() + interval '7 days'` as unknown as Date,
          inviterId: world.people.owner,
        }),
      ),
    ).toBe(SQLSTATE.checkViolation);
  });

  test("una misma persona no puede tener dos membresías en un workspace", async () => {
    expect(
      await rolledBack((tx) =>
        tx.insert(member).values({
          organizationId: world.workspaces.foc,
          userId: world.people.admin,
          role: "guest",
        }),
      ),
    ).toBe(SQLSTATE.uniqueViolation);
  });
});

describe("auth.handle-unique-case-insensitive", () => {
  test("@Angel con @angel existente se rechaza", async () => {
    expect(
      await rolledBack(async (tx) => {
        await newUser(tx, "angel");
        await newUser(tx, "Angel");
      }),
    ).toBe(SQLSTATE.checkViolation);
  });

  test("un handle con mayúsculas no se guarda nunca", async () => {
    expect(await rolledBack((tx) => newUser(tx, "Angel"))).toBe(SQLSTATE.checkViolation);
  });

  test("el mismo handle dos veces se rechaza", async () => {
    expect(
      await rolledBack(async (tx) => {
        await newUser(tx, "angel");
        await newUser(tx, "angel");
      }),
    ).toBe(SQLSTATE.uniqueViolation);
  });

  const homographs = [
    ["a cirílica", "\u0430ngel"],
    ["i sin punto", "\u0131van"],
    ["ángel con tilde", "\u00e1ngel"],
    ["a con diacrítico combinado", "a\u0301ngel"],
    ["dígito de ancho completo", "angel\uff11"],
    ["espacio de ancho cero", "an\u200bgel"],
    ["guion", "an-gel"],
    ["punto", "an.gel"],
    ["arroba", "@angel"],
    ["demasiado corto", "an"],
    ["demasiado largo", "a".repeat(31)],
    ["salto de línea final", "angel\n"],
  ] as const;
  for (const [label, handle] of homographs) {
    test(`homógrafo o carácter no permitido: ${label}`, async () => {
      expect(await rolledBack((tx) => newUser(tx, handle))).toBe(SQLSTATE.checkViolation);
    });
  }

  test("los límites válidos se aceptan: 3 y 30 caracteres de [a-z0-9_]", async () => {
    expect(await rolledBack((tx) => newUser(tx, "a_1"))).toBeUndefined();
    expect(await rolledBack((tx) => newUser(tx, "z".repeat(29) + "9"))).toBeUndefined();
  });
});

describe("clave del workspace", () => {
  for (const key of ["F", "FOCOSX", "foc", "FÓC", "F0C", "FOC\n"]) {
    test(`clave no válida: ${JSON.stringify(key)}`, async () => {
      expect(
        await rolledBack((tx) =>
          tx.insert(organization).values({ name: "x", slug: `x-${Math.random()}`, key }),
        ),
      ).toBe(SQLSTATE.checkViolation);
    });
  }

  test("una clave repetida se rechaza", async () => {
    expect(
      await rolledBack((tx) =>
        tx.insert(organization).values({ name: "x", slug: "x", key: "FOC" }),
      ),
    ).toBe(SQLSTATE.uniqueViolation);
  });
});

describe("grants", () => {
  test("un mismo recurso no puede tener dos grants para la misma persona", async () => {
    expect(
      await rolledBack((tx) =>
        tx.insert(grants).values({
          userId: world.people.guestView,
          workspaceId: world.workspaces.foc,
          resourceType: "project",
          resourceId: world.resources.project,
          level: "edit",
        }),
      ),
    ).toBe(SQLSTATE.uniqueViolation);
  });

  test("tipo de recurso y nivel fuera de su lista se rechazan", async () => {
    const base = {
      userId: world.people.guestView,
      workspaceId: world.workspaces.foc,
      resourceId: world.resources.task,
    };
    expect(
      await rolledBack((tx) =>
        tx.insert(grants).values({ ...base, resourceType: "board", level: "view" }),
      ),
    ).toBe(SQLSTATE.checkViolation);
    expect(
      await rolledBack((tx) =>
        tx.insert(grants).values({ ...base, resourceType: "task", level: "admin" }),
      ),
    ).toBe(SQLSTATE.checkViolation);
  });

  test("solo las invitaciones de guest llevan grant", async () => {
    expect(
      await rolledBack((tx) =>
        tx.insert(invitation).values({
          organizationId: world.workspaces.foc,
          email: "nuevo@foco.test",
          role: "member",
          expiresAt: sql`now() + interval '7 days'` as unknown as Date,
          inviterId: world.people.owner,
          grant: { resourceType: "project", resourceId: world.resources.project, level: "view" },
        }),
      ),
    ).toBe(SQLSTATE.checkViolation);
  });

  test("una invitación con grant y sin rol se rechaza", async () => {
    expect(
      await rolledBack((tx) =>
        tx.insert(invitation).values({
          organizationId: world.workspaces.foc,
          email: "nuevo@foco.test",
          role: null,
          expiresAt: sql`now() + interval '7 days'` as unknown as Date,
          inviterId: world.people.owner,
          grant: { resourceType: "project", resourceId: world.resources.project, level: "view" },
        }),
      ),
    ).toBe(SQLSTATE.checkViolation);
  });

  test("borrar el workspace borra sus membresías y sus grants", async () => {
    const left = await rolledBack(async (tx) => {
      await tx.delete(organization).where(eq(organization.id, world.workspaces.foc));
      const rest = await tx
        .select()
        .from(grants)
        .where(eq(grants.workspaceId, world.workspaces.foc));
      const members = await tx
        .select()
        .from(member)
        .where(eq(member.organizationId, world.workspaces.foc));
      if (rest.length + members.length !== 0) throw new Error("quedaron filas");
    });
    expect(left).toBeUndefined();
  });
});
