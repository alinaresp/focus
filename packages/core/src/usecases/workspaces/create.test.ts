import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createTestAuth } from "../../../test/auth";
import { createTestDb, type TestDb } from "../../../test/db";
import { expectEmits } from "../../../test/events";
import { createWorld, type World } from "../../../test/fixtures/world";
import { member, organization, user } from "../../db/schema/auth";
import { Conflict, Invalid, NotFound } from "../../errors";
import { freeSlug, slugPrefix } from "../../workspaces/naming";
import { createWorkspace } from "./create";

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
const ALLOWED = ["owner@foco.test", "admin@foco.test"];

describe("crear workspace", () => {
  test("el creador queda como owner; slug desde el nombre; evento workspace.created", async () => {
    const created = await expectEmits(
      db,
      createWorkspace,
      {
        actor: session(world.people.owner),
        signupEmails: ALLOWED,
        name: " Estudio  Ángel ",
        key: "ang",
      },
      ["workspace.created"],
    );
    expect(created).toMatchObject({ key: "ANG", slug: "estudio-angel" });
    const [membership] = await db
      .select({ role: member.role })
      .from(member)
      .where(eq(member.organizationId, created.workspaceId));
    expect(membership?.role).toBe("owner");
    const [row] = await db
      .select({ name: organization.name })
      .from(organization)
      .where(eq(organization.id, created.workspaceId));
    expect(row?.name).toBe("Estudio Ángel");
  });

  test("clave de 2 a 5 letras A-Z; nombre de una línea y hasta 80 caracteres", async () => {
    for (const key of ["A", "ABCDEF", "AB1", "ÁBC", "A B"]) {
      await expect(
        createWorkspace(db, {
          actor: session(world.people.owner),
          signupEmails: ALLOWED,
          name: "X",
          key,
        }),
      ).rejects.toBeInstanceOf(Invalid);
    }
    for (const name of ["", "   ", "a".repeat(81), "uno\ndos\u0000", "nombre\u202Eoculto"]) {
      await expect(
        createWorkspace(db, {
          actor: session(world.people.owner),
          signupEmails: ALLOWED,
          name,
          key: "OK",
        }),
      ).rejects.toBeInstanceOf(Invalid);
    }
  });

  test("slugPrefix cubre las variantes que freeSlug acorta", () => {
    const base = `${"a".repeat(35)}-bbbb`;
    const taken = new Set([base, ...Array.from({ length: 99 }, (_, i) => `${base}-${i + 2}`)]);
    const next = freeSlug(base, taken);
    expect(next.startsWith(slugPrefix(base))).toBe(true);
    for (const slug of taken) expect(slug.startsWith(slugPrefix(base))).toBe(true);
  });

  test("clave ocupada: conflicto; slug repetido: se numera", async () => {
    await expect(
      createWorkspace(db, {
        actor: session(world.people.owner),
        signupEmails: ALLOWED,
        name: "Otra",
        key: "FOC",
      }),
    ).rejects.toBeInstanceOf(Conflict);
    const second = await createWorkspace(db, {
      actor: session(world.people.owner),
      signupEmails: ALLOWED,
      name: "Estudio Ángel",
      key: "ANGB",
    });
    expect(second.slug).toBe("estudio-angel-2");
    const reserved = await createWorkspace(db, {
      actor: session(world.people.owner),
      signupEmails: ALLOWED,
      name: "Nuevo",
      key: "NUEV",
    });
    expect(reserved.slug).not.toBe("nuevo");
  });
});

describe("auth.non-allowlisted-cannot-create-workspace", () => {
  test("una cuenta fuera de la lista (p. ej., creada por invitación) no crea workspaces", async () => {
    const before = await db.$count(organization);
    for (const userId of [world.people.member, world.people.guestView, world.people.outsider]) {
      await expect(
        createWorkspace(db, {
          actor: session(userId),
          signupEmails: ALLOWED,
          name: "Mío",
          key: "MIO",
        }),
      ).rejects.toBeInstanceOf(NotFound);
    }
    expect(await db.$count(organization)).toBe(before);
  });

  test("ni con token, ni con el email sin verificar", async () => {
    const token = {
      via: "token" as const,
      userId: world.people.owner,
      activeWorkspaceId: null,
      scopes: ["read", "write"] as const,
      tokenId: crypto.randomUUID(),
      client: "cli" as const,
    };
    await expect(
      createWorkspace(db, { actor: token, signupEmails: ALLOWED, name: "Tok", key: "TOK" }),
    ).rejects.toBeInstanceOf(NotFound);
    await db.update(user).set({ emailVerified: false }).where(eq(user.id, world.people.admin));
    try {
      await expect(
        createWorkspace(db, {
          actor: session(world.people.admin),
          signupEmails: ALLOWED,
          name: "Sin verificar",
          key: "SVE",
        }),
      ).rejects.toBeInstanceOf(NotFound);
    } finally {
      await db.update(user).set({ emailVerified: true }).where(eq(user.id, world.people.admin));
    }
  });

  test("la ruta de Better Auth para crear sigue cerrada", async () => {
    const t = createTestAuth(db);
    const cookies = await t.signedIn("ana@foco.test");
    const result = await t.call("/organization/create", {
      body: { name: "Por la ruta", slug: "por-la-ruta" },
      cookies,
    });
    expect(result.status).toBe(404);
  });
});

describe("workspace activo tras crear (TRD H4)", () => {
  test("set-active con el id devuelto lo refleja al momento en la sesión", async () => {
    const t = createTestAuth(db);
    const cookies = await t.signedIn("bea@foco.test");
    const me = await t.call("/get-session", { cookies });
    const userId = (me.body as { user: { id: string } }).user.id;
    const created = await createWorkspace(db, {
      actor: session(userId),
      signupEmails: ["bea@foco.test"],
      name: "Bea",
      key: "BEA",
    });
    const active = await t.call("/organization/set-active", {
      body: { organizationId: created.workspaceId },
      cookies,
    });
    expect(active.status).toBe(200);
    // Como un navegador: cada Set-Cookie sustituye a la anterior del mismo nombre, la última gana.
    const jar = new Map<string, string>();
    for (const cookie of [...cookies, ...active.cookies]) jar.set(cookie.split("=")[0]!, cookie);
    const merged = [...jar.values()];
    const after = await t.call("/get-session", { cookies: merged });
    expect(
      (after.body as { session: { activeOrganizationId: string } }).session.activeOrganizationId,
    ).toBe(created.workspaceId);
  });
});
