// seed.refuses-production (TESTING-ADVERSARIAL §5, D30): `bun run db:seed` se niega antes de
// escribir nada con el entorno efectivo `production` o contra una base o una web que no son locales.
// En desarrollo deja la cuenta demo verificada (entra con su contraseña) y el workspace FOC; dos
// veces seguidas, lo mismo.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { createTestAuth } from "../../test/auth";
import { createPgTestDb } from "../../test/pg";
import { hashPassword } from "better-auth/crypto";
import { account, member, organization, user } from "./schema/auth";
import { Client } from "pg";
import pino from "pino";
import { sqlState } from "../../test/db";
import type { Db } from "./client";
import { projects } from "./schema/work";
import { DEMO_EMAIL, DEMO_PASSWORD, runSeed, seedRefusal } from "./seed";
import { DUE_GROUPS } from "../schemas/task-list";
import { createProject } from "../usecases/projects/create";
import { myTasks } from "../usecases/tasks/mine";

let db: Awaited<ReturnType<typeof createPgTestDb>>;
beforeAll(async () => {
  db = await createPgTestDb();
});
afterAll(async () => {
  await db.close();
});

const SEED = new URL("./seed-main.ts", import.meta.url).pathname;

/** Ejecuta la semilla como `bun run db:seed`, con solo las variables dadas. */
function seed(env: Record<string, string>) {
  const result = Bun.spawnSync(["bun", "--no-env-file", SEED], {
    env: { PATH: process.env["PATH"] ?? "", ...env },
  });
  return { code: result.exitCode, output: result.stdout.toString() + result.stderr.toString() };
}

const counts = async () => {
  const [row] = await db
    .execute<{
      users: number;
      workspaces: number;
      events: number;
      projects: number;
      tasks: number;
    }>(
      sql`SELECT (SELECT count(*)::int FROM "user") AS users,
               (SELECT count(*)::int FROM organization) AS workspaces,
               (SELECT count(*)::int FROM events) AS events,
               (SELECT count(*)::int FROM projects) AS projects,
               (SELECT count(*)::int FROM tasks) AS tasks`,
    )
    .then((result) => result.rows);
  return row;
};

describe("seed.refuses-production", () => {
  const local = () => ({ DATABASE_URL: db.url, APP_URL: "http://localhost:3000" });
  const remoteDb = () => {
    const url = new URL(db.url);
    url.hostname = "db.foco.example";
    return url.toString();
  };
  test.each([
    ["FOCO_ENV=production y NODE_ENV ausente", () => ({ ...local(), FOCO_ENV: "production" })],
    [
      "FOCO_ENV=production y NODE_ENV=development",
      () => ({ ...local(), FOCO_ENV: "production", NODE_ENV: "development" }),
    ],
    ["NODE_ENV=production sin FOCO_ENV", () => ({ ...local(), NODE_ENV: "production" })],
    [
      "base de datos remota",
      () => ({ ...local(), FOCO_ENV: "development", DATABASE_URL: remoteDb() }),
    ],
    [
      "URL local cuyo ?host= es remoto",
      () => ({
        ...local(),
        FOCO_ENV: "development",
        DATABASE_URL: `${db.url}${db.url.includes("?") ? "&" : "?"}host=db.foco.example`,
      }),
    ],
    [
      "web pública",
      () => ({ ...local(), FOCO_ENV: "development", APP_URL: "https://foco.example" }),
    ],
    ["FOCO_ENV inválido", () => ({ ...local(), FOCO_ENV: "produccion" })],
  ])("%s: sale con error sin escribir nada", async (_case, env) => {
    const before = await counts();
    const result = seed(env());
    expect(result.code).toBe(1);
    expect(result.output).toContain("la semilla no se ejecuta");
    expect(await counts()).toEqual(before);
  });
});

describe("semilla en desarrollo", () => {
  test("deja la cuenta demo verificada y FOC con ella de owner; repetirla no duplica nada", async () => {
    const env = { DATABASE_URL: db.url, APP_URL: "http://localhost:3000", FOCO_ENV: "development" };
    const first = seed(env);
    expect(first.output).not.toContain("error");
    expect(first.code).toBe(0);
    const after = await counts();
    expect(seed(env).code).toBe(0);
    expect(await counts()).toEqual(after);

    const [demo] = await db
      .select({ id: user.id, verified: user.emailVerified })
      .from(user)
      .where(eq(user.email, DEMO_EMAIL));
    expect(demo?.verified).toBe(true);
    const [foc] = await db
      .select({ role: member.role })
      .from(member)
      .innerJoin(organization, eq(organization.id, member.organizationId))
      .where(eq(organization.key, "FOC"));
    expect(foc?.role).toBe("owner");
    expect(after?.events).toBeGreaterThan(0);
    expect(after?.projects).toBeGreaterThanOrEqual(2);

    // Los ejemplos enseñan lo que hay: tareas en cada columna, y Mis tareas con cada grupo.
    const actor = { via: "session", userId: demo!.id, activeWorkspaceId: null } as const;
    const used = await db.execute<{ category: string }>(
      sql`SELECT DISTINCT c.category FROM tasks t JOIN columns c ON c.id = t.column_id`,
    );
    expect(used.rows.map((row) => row.category).sort()).toEqual([
      "active",
      "closed",
      "done",
      "not_started",
    ]);
    const [workspace] = await db.select({ id: organization.id }).from(organization);
    const mine = await myTasks(db as unknown as Db, { actor, workspaceId: workspace!.id });
    // En domingo no queda semana: lo de mañana es ya «Más adelante».
    const sunday = Temporal.Now.plainDateISO("Europe/Madrid").dayOfWeek === 7;
    for (const group of DUE_GROUPS) {
      if (group === "week" && sunday) continue;
      expect(mine.groups[group].length, group).toBeGreaterThan(0);
    }

    const t = createTestAuth(db, [DEMO_EMAIL]);
    expect((await t.signIn(DEMO_EMAIL, DEMO_PASSWORD)).status).toBe(200);
  });
});

describe("semilla sobre datos que ya existen", () => {
  test("FOC sin proyectos recibe los ejemplos; con uno propio, no se añade nada", async () => {
    const other = await createPgTestDb();
    const names = () => other.select({ name: projects.name }).from(projects);
    try {
      expect(seed(env(other.url)).code).toBe(0);
      const samples = await names();
      // Como la dejó la semilla de F0: la cuenta y el workspace, vacío.
      await other.execute(sql`TRUNCATE projects CASCADE`);
      expect(seed(env(other.url)).code).toBe(0);
      expect(await names()).toEqual(samples);
      await other.execute(sql`TRUNCATE projects CASCADE`);
      const [foc] = await other.select({ id: organization.id }).from(organization);
      const [demo] = await other.select({ id: user.id }).from(user);
      await createProject(other as unknown as Db, {
        actor: { via: "session", userId: demo!.id, activeWorkspaceId: null },
        workspaceId: foc!.id,
        name: "Lo mío",
      });
      expect(seed(env(other.url)).code).toBe(0);
      expect(await names()).toEqual([{ name: "Lo mío" }]);
    } finally {
      await other.close();
    }
  });

  test("dos semillas a la vez no repiten los ejemplos", async () => {
    const other = await createPgTestDb();
    try {
      expect(seed(env(other.url)).code).toBe(0);
      const samples = await other.select({ name: projects.name }).from(projects);
      await other.execute(sql`TRUNCATE projects CASCADE`);
      const log = pino({ level: "silent" });
      await Promise.all([1, 2, 3].map(() => runSeed(other as unknown as Db, log)));
      expect(await other.select({ name: projects.name }).from(projects)).toEqual(samples);
    } finally {
      await other.close();
    }
  });

  const env = (url: string) => ({
    DATABASE_URL: url,
    APP_URL: "http://localhost:3000",
    FOCO_ENV: "development",
  });

  test("una cuenta demo con otra contraseña: falla y no la toca", async () => {
    const other = await createPgTestDb();
    try {
      expect(seed(env(other.url)).code).toBe(0);
      const [demo] = await other
        .select({ id: user.id })
        .from(user)
        .where(eq(user.email, DEMO_EMAIL));
      const changed = await hashPassword("otra-contrasena-cualquiera-9");
      await other.update(account).set({ password: changed }).where(eq(account.userId, demo!.id));
      const result = seed(env(other.url));
      expect(result.code).toBe(1);
      expect(result.output).toContain("otra contraseña");
      const [kept] = await other
        .select({ password: account.password })
        .from(account)
        .where(eq(account.userId, demo!.id));
      expect(kept?.password).toBe(changed);
    } finally {
      await other.close();
    }
  });

  test("FOC de otra cuenta: falla y no cambia la propiedad", async () => {
    const other = await createPgTestDb();
    try {
      await other.transaction(async (tx) => {
        const [someone] = await tx
          .insert(user)
          .values({ name: "Otra", email: "otra@foco.test", handle: "otra", emailVerified: true })
          .returning({ id: user.id });
        const [foc] = await tx
          .insert(organization)
          .values({ name: "Foco", slug: "foco", key: "FOC" })
          .returning({ id: organization.id });
        await tx
          .insert(member)
          .values({ organizationId: foc!.id, userId: someone!.id, role: "owner" });
      });
      const result = seed(env(other.url));
      expect(result.code).toBe(1);
      expect(result.output).toContain("no es de la cuenta demo");
      // Tampoco queda la cuenta demo: la semilla es todo o nada.
      expect(await other.select().from(user).where(eq(user.email, DEMO_EMAIL))).toEqual([]);
      expect(await other.select().from(account)).toEqual([]);
      const owners = await other
        .select({ email: user.email })
        .from(member)
        .innerJoin(user, eq(user.id, member.userId))
        .where(eq(member.role, "owner"));
      expect(owners).toEqual([{ email: "otra@foco.test" }]);
    } finally {
      await other.close();
    }
  });
});

test("seed.refuses-production: un servidor sin la marca de desarrollo (p. ej. por un túnel) no se toca", async () => {
  const other = await createPgTestDb();
  try {
    // Como un servidor cuyo cluster_name no es el del Postgres de desarrollo.
    await expect(
      runSeed(other as unknown as Db, pino({ level: "silent" }), { clusterName: "foco-otro" }),
    ).rejects.toThrow("cluster_name=foco-otro");
    expect(await other.select().from(user)).toEqual([]);
  } finally {
    await other.close();
  }
});

test("la marca es del servidor: ni la conexión ni ALTER DATABASE la cambian", async () => {
  const name = new URL(db.url).pathname.slice(1);
  expect(
    await sqlState(() => db.execute(sql.raw(`ALTER DATABASE "${name}" SET cluster_name = 'x'`))),
  ).toBe("55P02");
  const withOptions = new URL(db.url);
  withOptions.searchParams.set("options", "-c cluster_name=foco-dev");
  const client = new Client({ connectionString: withOptions.toString() });
  await expect(client.connect()).rejects.toThrow();
  await client.end().catch(() => {});
});

test("seedRefusal admite una base por socket Unix", () => {
  expect(
    seedRefusal({
      DATABASE_URL: "postgresql:///foco?host=/var/run/postgresql",
      FOCO_ENV: "development",
    }),
  ).toBeNull();
});

test("con el handle demo ocupado por otra cuenta, la demo usa el primero libre", async () => {
  const other = await createPgTestDb();
  try {
    await other
      .insert(user)
      .values({ name: "Otra", email: "otra@foco.test", handle: "demo", emailVerified: true });
    const result = seed({
      DATABASE_URL: other.url,
      APP_URL: "http://localhost:3000",
      FOCO_ENV: "development",
    });
    expect(result.code).toBe(0);
    const [demo] = await other
      .select({ handle: user.handle })
      .from(user)
      .where(eq(user.email, DEMO_EMAIL));
    expect(demo?.handle).toBe("demo_1");
  } finally {
    await other.close();
  }
});
