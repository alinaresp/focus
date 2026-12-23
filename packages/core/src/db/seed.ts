// Semilla de desarrollo (F0-T21, README): cuenta demo verificada y workspace FOC, con proyectos y tareas
// de ejemplo si no tiene ninguno (seed-work.ts). Solo en local:
// `seedRefusal` la para antes de conectar si el entorno es de producción (D30) o si la base o la
// web no son locales. Repetirla no duplica nada.
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { and, eq, like, sql } from "drizzle-orm";
import { Client } from "pg";
import type { Logger } from "pino";
import { resolveFocoEnv } from "../env";
import { createWorkspace } from "../usecases/workspaces/create";
import type { Db } from "./client";
import { account, member, organization, user } from "./schema/auth";
import { projects } from "./schema/work";
import { seedWork } from "./seed-work";

export const DEMO_EMAIL = "demo@foco.localhost";
/** Pública a propósito (README): solo existe en bases locales. */
export const DEMO_PASSWORD = ["foco", "demo", "tablero", "azul"].join("-");
export const DEMO_WORKSPACE = { name: "Foco", key: "FOC" } as const;

/** Hosts de una instalación local: el equipo y el servicio `postgres` de compose. */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "postgres"]);

function isLocalWeb(url: string): boolean {
  return URL.canParse(url) && LOCAL_HOSTS.has(new URL(url).hostname);
}

/** El host al que conectaría node-postgres, no el de la URL: `?host=` y PGHOST mandan sobre él.
 * Crear el cliente no conecta. Un socket Unix (ruta) es de este equipo. */
function isLocalDatabase(url: string | undefined): boolean {
  if (url === undefined || url === "") return false;
  let host: string;
  try {
    host = new Client({ connectionString: url }).host;
  } catch {
    return false;
  }
  return host.startsWith("/") || LOCAL_HOSTS.has(host) || LOCAL_HOSTS.has(`[${host}]`);
}

/** La semilla no puede dejar la cuenta demo o FOC como dice el README sin pisar datos. */
export class SeedConflict extends Error {
  override readonly name = "SeedConflict";
}

/** Por qué no se puede sembrar con estas variables, o null si se puede. No dice valores. */
export function seedRefusal(source: Record<string, string | undefined>): string | null {
  const focoEnv = resolveFocoEnv(source);
  if (focoEnv === undefined) return "FOCO_ENV no es development, test ni production";
  if (focoEnv === "production") return "el entorno efectivo es production (FOCO_ENV, NODE_ENV)";
  if (!isLocalDatabase(source["DATABASE_URL"])) return "DATABASE_URL no apunta a una base local";
  const appUrl = source["APP_URL"];
  if (appUrl !== undefined && appUrl !== "" && !isLocalWeb(appUrl)) {
    return "APP_URL no es una dirección local";
  }
  return null;
}

/** `cluster_name` del Postgres de desarrollo (compose.dev.yml): se fija al arrancar el servidor. */
export const DEV_CLUSTER_NAME = "foco-dev";

/** Todo en una transacción: si algo choca, no queda nada a medias. Antes de escribir, la base debe
 * llevar la marca de desarrollo: el host local no basta (un túnel a producción también lo es). */
export async function runSeed(
  db: Db,
  log: Logger,
  options: { clusterName?: string } = {},
): Promise<void> {
  const expected = options.clusterName ?? DEV_CLUSTER_NAME;
  await db
    .transaction(async (tx) => {
      // `cluster_name` es de contexto postmaster: ni `options=-c ...` ni ALTER DATABASE lo cambian.
      const result = (await tx.execute(
        sql`SELECT current_setting('cluster_name') AS value`,
      )) as unknown as { rows: { value: string }[] };
      if (result.rows[0]?.value !== expected) {
        throw new SeedConflict(
          `el servidor no tiene cluster_name=${expected} (solo el Postgres de compose.dev.yml)`,
        );
      }
      return seedIn(tx as unknown as Db);
    })
    .then((created) => {
      // Después de confirmar: un fallo deshace todo y no deja dicho que algo se creó.
      for (const line of created) log.info(line);
    });
  log.info("semilla aplicada");
}

/** El handle de la cuenta demo: `demo`, o el primero libre (`demo_1`, `demo_2`…) si alguien lo usa. */
async function freeDemoHandle(db: Db): Promise<string> {
  const taken = new Set(
    (await db.select({ handle: user.handle }).from(user).where(like(user.handle, "demo%"))).map(
      (row) => row.handle,
    ),
  );
  let handle = "demo";
  for (let n = 1; taken.has(handle); n++) handle = `demo_${n}`;
  return handle;
}

async function seedIn(db: Db): Promise<string[]> {
  const created: string[] = [];
  let [demo] = await db
    .select({ id: user.id, verified: user.emailVerified, timezone: user.timezone })
    .from(user)
    .where(eq(user.email, DEMO_EMAIL));
  if (demo !== undefined) {
    // Ya existía: vale si sigue como la deja la semilla; si no, se avisa sin tocarla.
    const [credential] = await db
      .select({ password: account.password })
      .from(account)
      .where(and(eq(account.userId, demo.id), eq(account.providerId, "credential")));
    const works =
      demo.verified &&
      typeof credential?.password === "string" &&
      (await verifyPassword({ hash: credential.password, password: DEMO_PASSWORD }));
    if (!works) {
      throw new SeedConflict(
        `${DEMO_EMAIL} ya existe sin verificar o con otra contraseña: bórrala o cámbiala a mano`,
      );
    }
  } else {
    const password = await hashPassword(DEMO_PASSWORD);
    demo = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(user)
        .values({
          name: "Cuenta demo",
          email: DEMO_EMAIL,
          handle: await freeDemoHandle(tx as unknown as Db),
          emailVerified: true,
          timezone: "Europe/Madrid",
        })
        .returning({ id: user.id, timezone: user.timezone });
      await tx.insert(account).values({
        userId: created!.id,
        accountId: created!.id,
        providerId: "credential",
        password,
      });
      return { id: created!.id, verified: true, timezone: created!.timezone };
    });
    created.push(`cuenta demo creada: ${DEMO_EMAIL}`);
  }

  const actor = { via: "session", userId: demo.id, activeWorkspaceId: null } as const;
  let workspaceId: string;
  const [existing] = await db
    .select({ id: organization.id })
    .from(organization)
    .where(eq(organization.key, DEMO_WORKSPACE.key));
  if (existing !== undefined) {
    const [owner] = await db
      .select({ role: member.role })
      .from(member)
      .where(and(eq(member.organizationId, existing.id), eq(member.userId, demo.id)));
    if (owner?.role !== "owner") {
      throw new SeedConflict(
        `el workspace ${DEMO_WORKSPACE.key} ya existe y no es de la cuenta demo`,
      );
    }
    workspaceId = existing.id;
  } else {
    ({ workspaceId } = await createWorkspace(db, {
      actor,
      signupEmails: [DEMO_EMAIL],
      ...DEMO_WORKSPACE,
    }));
    created.push(`workspace creado: ${DEMO_WORKSPACE.key}`);
  }

  // Con algún proyecto, aunque esté archivado, el workspace ya es de quien lo usa: no se le añade nada.
  // Con el workspace bloqueado hasta confirmar: dos semillas a la vez no repiten los ejemplos.
  await db
    .select({ id: organization.id })
    .from(organization)
    .where(eq(organization.id, workspaceId))
    .for("update");
  const [project] = await db
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.workspaceId, workspaceId))
    .limit(1);
  if (project === undefined) {
    const samples = await seedWork(db, {
      actor,
      userId: demo.id,
      workspaceId,
      today: Temporal.Now.plainDateISO(demo.timezone),
    });
    created.push(`ejemplos creados: ${samples.projects} proyectos y ${samples.tasks} tareas`);
  }
  return created;
}
