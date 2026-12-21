// Hipótesis H1–H5 y H7 del TRD §16 sobre el plugin `organization` de Better Auth 1.7.31. Se prueban
// contra una instancia "de serie" (el plugin con sus rutas abiertas y sus hooks), que es lo que la
// configuración de Foco cierra; H4 se prueba además contra la instancia real.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { organization as organizationPlugin } from "better-auth/plugins";
import { eq, sql } from "drizzle-orm";
import { schema } from "../db/client";
import { invitation, member, organization, session, user } from "../db/schema/auth";
import { APP_URL, createTestAuth, STRONG_PASSWORD } from "../../test/auth";
import { createTestDb, type TestDb } from "../../test/db";
import { AUTH_BASE_PATH } from "./better-auth";
import { organizationSchema, userAdditionalFields } from "./schema-options";

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb();
  // Estas pruebas miden el plugin de serie, que crea el workspace y su owner en escrituras
  // separadas (H2): con la comprobación de owner al confirmar de Foco, su alta fallaría siempre.
  await db.execute(sql`ALTER TABLE organization DISABLE TRIGGER organization_owner_required`);
});
afterAll(() => db.close());

interface InvitationMail {
  email: string;
  role: string;
  invitationId: string;
}

/** Better Auth con el plugin tal cual: sin `disabledPaths`, con sus hooks y su envío. */
function stockAuth(
  hooks: {
    afterAddMember?: (data: Record<string, unknown>) => void;
    userCommitted?: (id: string) => Promise<void>;
  } = {},
) {
  const invitations: InvitationMail[] = [];
  let beforeCreateInvitation = 0;
  const auth = betterAuth({
    baseURL: APP_URL,
    basePath: AUTH_BASE_PATH,
    secret: "secreto-de-tests-con-mas-de-32-caracteres",
    trustedOrigins: [APP_URL],
    telemetry: { enabled: false },
    logger: { disabled: true },
    rateLimit: { enabled: false },
    database: drizzleAdapter(db, { provider: "pg", schema, transaction: true }),
    advanced: { database: { generateId: "uuid" } },
    user: { additionalFields: userAdditionalFields },
    session: { cookieCache: { enabled: true, maxAge: 60 } },
    emailAndPassword: { enabled: true },
    ...(hooks.userCommitted === undefined
      ? {}
      : {
          databaseHooks: {
            // Better Auth encola los hooks `after` hasta confirmar su transacción.
            user: { create: { after: (created) => hooks.userCommitted!(created.id) } },
          },
        }),
    plugins: [
      organizationPlugin({
        creatorRole: "owner",
        schema: organizationSchema,
        sendInvitationEmail: async (data) => {
          invitations.push({ email: data.email, role: data.role, invitationId: data.id });
        },
        organizationHooks: {
          beforeCreateInvitation: async () => {
            beforeCreateInvitation += 1;
          },
          afterAddMember: async (data) => {
            hooks.afterAddMember?.(data as unknown as Record<string, unknown>);
          },
        },
      }),
    ],
  });

  async function call(path: string, body?: unknown, cookies: string[] = []) {
    const headers = new Headers({ origin: APP_URL, "content-type": "application/json" });
    if (cookies.length > 0) headers.set("cookie", cookies.join("; "));
    const response = await auth.handler(
      new Request(`${APP_URL}${AUTH_BASE_PATH}${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
    const text = await response.text();
    const setCookies = response.headers.getSetCookie().map((cookie) => cookie.split(";")[0] ?? "");
    return {
      status: response.status,
      text,
      body: text === "" ? null : (JSON.parse(text) as unknown),
      cookies: setCookies,
    };
  }

  /** Registra (sin verificación, la instancia de serie no la pide) y devuelve id y cookies. */
  async function account(email: string, handle: string) {
    const result = await call("/sign-up/email", {
      name: handle,
      email,
      password: STRONG_PASSWORD,
      handle,
    });
    if (result.status !== 200) throw new Error(result.text);
    const { user: created } = result.body as { user: { id: string } };
    return { id: created.id, cookies: result.cookies };
  }

  return {
    auth,
    call,
    account,
    invitations,
    beforeCreateInvitations: () => beforeCreateInvitation,
  };
}

/** Sustituye en `jar` las cookies que traiga `fresh` (mismo nombre). */
function merge(jar: string[], fresh: string[]): string[] {
  const names = new Set(fresh.map((cookie) => cookie.split("=")[0]));
  return [...jar.filter((cookie) => !names.has(cookie.split("=")[0])), ...fresh];
}

const activeOf = (body: unknown) =>
  (body as { session?: { activeOrganizationId?: string | null } } | null)?.session
    ?.activeOrganizationId ?? null;

describe("H1: la clave del workspace y beforeCreateOrganization", () => {
  test("el plugin rechaza crear sin `key` (campo requerido) antes de escribir; no hace falta el hook", async () => {
    const stock = stockAuth();
    const owner = await stock.account("h1@foco.test", "h1_owner");
    const without = await stock.call(
      "/organization/create",
      { name: "Sin clave", slug: "sin-clave" },
      owner.cookies,
    );
    expect(without.status).toBe(400);
    expect(await db.select().from(organization).where(eq(organization.slug, "sin-clave"))).toEqual(
      [],
    );
    const withKey = await stock.call(
      "/organization/create",
      { name: "Con clave", slug: "con-clave", key: "CCL" },
      owner.cookies,
    );
    expect(withKey.status).toBe(200);
  });
});

// H2 se prueba contra Postgres real en `hypotheses-pg.test.ts`: PGlite tiene una sola sesión y no
// distingue conexiones. Aquí queda lo que sí muestra: los hooks `after` llegan ya confirmados.
describe("H2: Better Auth escribe en su propia transacción", () => {
  test("los hooks `after` se ejecutan con el alta ya confirmada: no pueden formar parte de ella", async () => {
    const seen: string[] = [];
    const stock = stockAuth({
      userCommitted: async (id) => {
        const rows = await db.select({ id: user.id }).from(user).where(eq(user.id, id));
        seen.push(rows.length > 0 ? "visible" : "invisible");
      },
    });
    await stock.account("h2@foco.test", "h2_user");
    expect(seen).toEqual(["visible"]);
  });
});

describe("H3: las rutas del plugin no miran el rol", () => {
  test("un guest lee por HTTP los miembros del workspace con sus emails", async () => {
    const stock = stockAuth();
    const owner = await stock.account("h3-owner@foco.test", "h3_owner");
    const guest = await stock.account("h3-guest@foco.test", "h3_guest");
    const created = await stock.call(
      "/organization/create",
      { name: "H3", slug: "h3", key: "HTR" },
      owner.cookies,
    );
    const { id: organizationId } = created.body as { id: string };
    await db.insert(member).values({ organizationId, userId: guest.id, role: "guest" });

    const members = await stock.call(
      `/organization/list-members?organizationId=${organizationId}`,
      undefined,
      guest.cookies,
    );
    expect(members.status).toBe(200);
    expect(members.text).toContain("h3-owner@foco.test");
    const full = await stock.call(
      `/organization/get-full-organization?organizationId=${organizationId}`,
      undefined,
      guest.cookies,
    );
    expect(full.status).toBe(200);
    expect(full.text).toContain("h3-owner@foco.test");
  });
});

describe("H4: la cookie cacheada y el workspace activo", () => {
  test("de serie, crear un workspace cambia el activo en la base pero no en la cookie cacheada", async () => {
    const stock = stockAuth();
    const owner = await stock.account("h4-stock@foco.test", "h4_stock");
    const created = await stock.call(
      "/organization/create",
      { name: "H4", slug: "h4", key: "HCU" },
      owner.cookies,
    );
    const { id: organizationId } = created.body as { id: string };
    const [row] = await db
      .select({ active: session.activeOrganizationId })
      .from(session)
      .where(eq(session.userId, owner.id));
    expect(row?.active).toBe(organizationId);
    const cached = await stock.call(
      "/get-session",
      undefined,
      merge(owner.cookies, created.cookies),
    );
    expect(activeOf(cached.body)).toBeNull();
  });

  test("en Foco, tras escribir el activo en la base, `set-active` reescribe la cookie y lo refleja", async () => {
    const t = createTestAuth(db);
    const cookies = await t.signedIn("ana@foco.test");
    const [owner] = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, "ana@foco.test"));
    const org = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(organization)
        .values({ name: "H4 Foco", slug: "h4-foco", key: "HCF" })
        .returning({ id: organization.id });
      await tx.insert(member).values({ organizationId: row!.id, userId: owner!.id, role: "owner" });
      return row;
    });
    // Lo que hará `workspaces.create`: escribir el activo en la sesión, directamente.
    await db
      .update(session)
      .set({ activeOrganizationId: org!.id })
      .where(eq(session.userId, owner!.id));

    const stale = await t.call("/get-session", { method: "GET", cookies });
    expect(activeOf(stale.body)).toBeNull();

    const setActive = await t.call("/organization/set-active", {
      body: { organizationId: org!.id },
      cookies,
    });
    expect(setActive.status).toBe(200);
    const fresh = await t.call("/get-session", {
      method: "GET",
      cookies: merge(cookies, setActive.cookies),
    });
    expect(activeOf(fresh.body)).toBe(org!.id);
  });
});

describe("H5: reenviar una invitación", () => {
  test("`resend` reenvía la pendiente con el rol antiguo y sin pasar por beforeCreateInvitation", async () => {
    const stock = stockAuth();
    const owner = await stock.account("h5-owner@foco.test", "h5_owner");
    const created = await stock.call(
      "/organization/create",
      { name: "H5", slug: "h5", key: "HCI" },
      owner.cookies,
    );
    const { id: organizationId } = created.body as { id: string };
    const body = { email: "h5-invitada@foco.test", organizationId };
    expect(
      (await stock.call("/organization/invite-member", { ...body, role: "member" }, owner.cookies))
        .status,
    ).toBe(200);
    expect(stock.beforeCreateInvitations()).toBe(1);

    const resent = await stock.call(
      "/organization/invite-member",
      { ...body, role: "admin", resend: true },
      owner.cookies,
    );
    expect(resent.status).toBe(200);
    expect(stock.invitations.map((mail) => mail.role)).toEqual(["member", "member"]);
    expect(stock.beforeCreateInvitations()).toBe(1);
    const rows = await db
      .select({ role: invitation.role })
      .from(invitation)
      .where(eq(invitation.email, body.email));
    expect(rows).toEqual([{ role: "member" }]);
  });
});

describe("H7: afterAddMember no sabe quién actúa", () => {
  test("el hook recibe el miembro, su cuenta y el workspace, pero no a quien lo añade", async () => {
    const received: Record<string, unknown>[] = [];
    const stock = stockAuth({ afterAddMember: (data) => received.push(data) });
    const owner = await stock.account("h7-owner@foco.test", "h7_owner");
    const added = await stock.account("h7-added@foco.test", "h7_added");
    const created = await stock.call(
      "/organization/create",
      { name: "H7", slug: "h7", key: "HSI" },
      owner.cookies,
    );
    const { id: organizationId } = created.body as { id: string };
    await stock.auth.api.addMember({ body: { userId: added.id, role: "member", organizationId } });

    // También salta al crear el workspace (para su creador); aquí interesa el alta de `added`.
    const forAdded = received.filter((data) => (data["user"] as { id: string }).id === added.id);
    expect(forAdded).toHaveLength(1);
    expect(Object.keys(forAdded[0]!).toSorted()).toEqual(["member", "organization", "user"]);
    expect(JSON.stringify(forAdded[0])).not.toContain(owner.id);
  });
});
