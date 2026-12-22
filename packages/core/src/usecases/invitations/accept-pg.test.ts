import { afterAll, beforeAll, expect, test } from "bun:test";
import { and, eq, sql } from "drizzle-orm";
import { addGrantableResources } from "../../../test/work";
import { session } from "../../../test/invitations";
import { createPgTestDb, waitForBackend } from "../../../test/pg";
import { invitation, member, organization, user } from "../../db/schema/auth";
import { grants } from "../../db/schema/grants";
import { Conflict, Forbidden, NotFound } from "../../errors";
import { lockInvitee } from "../../invitations/lock";
import { changeMemberRole } from "../members/change-role";
import { removeMember } from "../members/remove";
import { deleteWorkspace } from "../workspaces/delete";
import { acceptInvitation } from "./accept";
import { createInvitation } from "./create";

// auth.accept-invitation-idempotent y auth.accept-invitation-adds-grants con conexiones de verdad.
let db: Awaited<ReturnType<typeof createPgTestDb>>;
let owner: string;
let workspaceId: string;
const PROJECT = "0190a000-0000-7000-8000-0000000000a1";
const TASK = "0190a000-0000-7000-8000-0000000000a2";

beforeAll(async () => {
  db = await createPgTestDb();
  const [row] = await db
    .insert(user)
    .values({ name: "Dueña", email: "duena@foco.test", handle: "duena", emailVerified: true })
    .returning({ id: user.id });
  owner = row!.id;
  workspaceId = await db.transaction(async (tx) => {
    const [ws] = await tx
      .insert(organization)
      .values({ name: "Paralelo", slug: "paralelo", key: "PAR" })
      .returning({ id: organization.id });
    await tx.insert(member).values({ organizationId: ws!.id, userId: owner, role: "owner" });
    return ws!.id;
  });
  await addGrantableResources(db, [
    { resourceType: "project", resourceId: PROJECT, workspaceId },
    { resourceType: "task", resourceId: TASK, workspaceId },
  ]);
});
afterAll(async () => {
  await db.close();
});

async function guestInvite(email: string, resourceType: "project" | "task", resourceId: string) {
  const result = await createInvitation(db, {
    actor: session(owner),
    workspaceId,
    email,
    role: "guest",
    grant: { resourceType, resourceId, level: "view" },
  });
  if (result.outcome !== "invited") throw new Error("se esperaba una invitación");
  return result.invitationId;
}

async function account(handle: string) {
  const [row] = await db
    .insert(user)
    .values({ name: handle, email: `${handle}@foco.test`, handle, emailVerified: true })
    .returning({ id: user.id });
  return row!.id;
}

const counts = async (userId: string) => ({
  members: await db.$count(
    member,
    and(eq(member.organizationId, workspaceId), eq(member.userId, userId)),
  ),
  grants: await db.$count(grants, eq(grants.userId, userId)),
});

test("la misma invitación aceptada dos veces a la vez: una membresía y un grant", async () => {
  for (let round = 0; round < 5; round++) {
    const userId = await account(`doble_${round}`);
    const invitationId = await guestInvite(`doble_${round}@foco.test`, "project", PROJECT);
    const results = await Promise.allSettled(
      [0, 1].map(() => acceptInvitation(db, { actor: session(userId), invitationId })),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected");
    expect(rejected?.status === "rejected" && rejected.reason).toBeInstanceOf(Conflict);
    expect(await counts(userId)).toEqual({ members: 1, grants: 1 });
  }
});

test("dos invitaciones distintas aceptadas a la vez: una membresía y los dos grants", async () => {
  for (let round = 0; round < 5; round++) {
    const userId = await account(`par_${round}`);
    const email = `par_${round}@foco.test`;
    const ids = [
      await guestInvite(email, "project", PROJECT),
      await guestInvite(email, "task", TASK),
    ];
    const results = await Promise.allSettled(
      ids.map((invitationId) => acceptInvitation(db, { actor: session(userId), invitationId })),
    );
    expect(results.map((r) => r.status)).toEqual(["fulfilled", "fulfilled"]);
    expect(await counts(userId)).toEqual({ members: 1, grants: 2 });
  }
});

/** Guest del workspace con un grant de proyecto, ya aceptado. */
async function existingGuest(handle: string) {
  const userId = await account(handle);
  const first = await guestInvite(`${handle}@foco.test`, "project", PROJECT);
  await acceptInvitation(db, { actor: session(userId), invitationId: first });
  return userId;
}

/** Grants lentos de escribir: abre la ventana entre leer el rol y escribir el grant. */
async function withSlowGrants(run: () => Promise<void>) {
  await db.execute(sql`CREATE FUNCTION test_slow_grant() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_sleep(0.4); RETURN NEW; END $$`);
  await db.execute(sql`CREATE TRIGGER test_slow_grant BEFORE INSERT ON grants
    FOR EACH ROW EXECUTE FUNCTION test_slow_grant()`);
  try {
    await run();
  } finally {
    await db.execute(sql`DROP TRIGGER test_slow_grant ON grants`);
    await db.execute(sql`DROP FUNCTION test_slow_grant()`);
  }
}

const removeSoon = (userId: string) =>
  waitForBackend(db, "PgSleep").then(() =>
    removeMember(db, { actor: session(owner), workspaceId, userId }),
  );

test("quitar a un guest mientras acepta otra invitación no deja grants sueltos", async () => {
  // La segunda invitación se crea antes de que sea guest (después, el grant se sumaría directo).
  const userId = await account("quitada");
  const first = await guestInvite("quitada@foco.test", "project", PROJECT);
  const invitationId = await guestInvite("quitada@foco.test", "task", TASK);
  await acceptInvitation(db, { actor: session(userId), invitationId: first });
  await withSlowGrants(async () => {
    await Promise.all([
      acceptInvitation(db, { actor: session(userId), invitationId }),
      removeSoon(userId),
    ]);
  });
  expect(await counts(userId)).toEqual({ members: 0, grants: 0 });
});

test("quitar a un guest mientras se le suma un grant directo no deja grants sueltos", async () => {
  const userId = await existingGuest("directa");
  await withSlowGrants(async () => {
    await Promise.all([
      createInvitation(db, {
        actor: session(owner),
        workspaceId,
        email: "directa@foco.test",
        role: "guest",
        grant: { resourceType: "task", resourceId: TASK, level: "view" },
      }),
      removeSoon(userId),
    ]);
  });
  expect(await counts(userId)).toEqual({ members: 0, grants: 0 });
});

test("dos admins invitan al mismo email a la vez: un solo enlace vigente", async () => {
  for (let round = 0; round < 5; round++) {
    const email = `misma_${round}@foco.test`;
    await Promise.all(
      (["member", "admin"] as const).map((role) =>
        createInvitation(db, { actor: session(owner), workspaceId, email, role }),
      ),
    );
    const pending = await db
      .select({ id: invitation.id })
      .from(invitation)
      .where(and(eq(invitation.email, email), eq(invitation.status, "pending")));
    expect(pending).toHaveLength(1);
  }
});

test("invitar a quien está aceptando espera a que acepte: no deja un enlace nuevo", async () => {
  const userId = await account("aceptando");
  const invitationId = await guestInvite("aceptando@foco.test", "project", PROJECT);
  let outcome: unknown;
  await withSlowGrants(async () => {
    const accepting = acceptInvitation(db, { actor: session(userId), invitationId });
    await waitForBackend(db, "PgSleep");
    outcome = await createInvitation(db, {
      actor: session(owner),
      workspaceId,
      email: "aceptando@foco.test",
      role: "guest",
      grant: { resourceType: "project", resourceId: PROJECT, level: "view" },
    }).catch((error: unknown) => error);
    await accepting;
  });
  // Ya era guest con ese grant: nada que sumar.
  expect(outcome).toBeInstanceOf(Conflict);
  const pending = await db
    .select({ id: invitation.id })
    .from(invitation)
    .where(and(eq(invitation.email, "aceptando@foco.test"), eq(invitation.status, "pending")));
  expect(pending).toHaveLength(0);
});

test("borrar el workspace mientras alguien acepta: ambos terminan, sin interbloqueo", async () => {
  const doomed = await db.transaction(async (tx) => {
    const [ws] = await tx
      .insert(organization)
      .values({ name: "Condenado", slug: "condenado", key: "CON" })
      .returning({ id: organization.id });
    await tx.insert(member).values({ organizationId: ws!.id, userId: owner, role: "owner" });
    return ws!.id;
  });
  const doomedProject = "0190a000-0000-7000-8000-0000000000a3";
  await addGrantableResources(db, [
    { resourceType: "project", resourceId: doomedProject, workspaceId: doomed },
  ]);
  const userId = await account("condenada");
  const created = await createInvitation(db, {
    actor: session(owner),
    workspaceId: doomed,
    email: "condenada@foco.test",
    role: "guest",
    grant: { resourceType: "project", resourceId: doomedProject, level: "view" },
  });
  if (created.outcome !== "invited") throw new Error("se esperaba una invitación");
  // Una consulta lenta a `grant_targets` abre la ventana entre bloquear la invitación y escribir.
  await db.execute(sql`CREATE FUNCTION test_slow_true() RETURNS boolean LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_sleep(0.4); RETURN true; END $$`);
  // La vista real de la migración 0010, con el filtro lento.
  const targets = sql.raw(`SELECT 'project'::text AS resource_type, id AS resource_id, workspace_id
    FROM projects UNION ALL SELECT 'task'::text, id, workspace_id FROM tasks`);
  await db.execute(sql`CREATE OR REPLACE VIEW grant_targets AS
    SELECT * FROM (${targets}) AS targets WHERE test_slow_true()`);
  try {
    const results = await Promise.allSettled([
      acceptInvitation(db, { actor: session(userId), invitationId: created.invitationId }),
      waitForBackend(db, "PgSleep").then(() =>
        deleteWorkspace(db, { actor: session(owner), workspaceId: doomed, confirmKey: "CON" }),
      ),
    ]);
    expect(results.map((r) => r.status)).toEqual(["fulfilled", "fulfilled"]);
  } finally {
    await db.execute(sql`CREATE OR REPLACE VIEW grant_targets AS ${targets}`);
    await db.execute(sql`DROP FUNCTION test_slow_true()`);
  }
  expect(await db.$count(organization, eq(organization.id, doomed))).toBe(0);
});

test("una invitación que caduca mientras la aceptación espera un candado no se acepta", async () => {
  const userId = await account("justa");
  const invitationId = await guestInvite("justa@foco.test", "project", PROJECT);
  await db
    .update(invitation)
    .set({ expiresAt: sql`clock_timestamp() + interval '300 milliseconds'` as unknown as Date })
    .where(eq(invitation.id, invitationId));
  // Otra operación sobre el mismo invitado retiene su candado hasta pasada la caducidad.
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let locked = () => {};
  const holding = new Promise<void>((resolve) => {
    locked = resolve;
  });
  const holder = db.transaction(async (tx) => {
    await lockInvitee(tx, workspaceId, "justa@foco.test");
    locked();
    await released;
  });
  await holding;
  const accepted = acceptInvitation(db, { actor: session(userId), invitationId });
  await waitForBackend(db, "advisory");
  await Bun.sleep(400);
  release();
  await holder;
  await expect(accepted).rejects.toBeInstanceOf(NotFound);
  expect(await counts(userId)).toEqual({ members: 0, grants: 0 });
});

test("dos admins que se degradan a la vez: solo pasa uno", async () => {
  const [a, b] = [await account("adm_uno"), await account("adm_dos")];
  await db.insert(member).values([
    { organizationId: workspaceId, userId: a, role: "admin" },
    { organizationId: workspaceId, userId: b, role: "admin" },
  ]);
  // Actualizar una membresía tarda: los dos pasarían la autorización antes de que nadie confirme.
  await db.execute(sql`CREATE FUNCTION test_slow_member() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_sleep(0.3); RETURN NEW; END $$`);
  await db.execute(sql`CREATE TRIGGER test_slow_member BEFORE UPDATE ON member
    FOR EACH ROW EXECUTE FUNCTION test_slow_member()`);
  try {
    const results = await Promise.allSettled([
      changeMemberRole(db, { actor: session(a), workspaceId, userId: b, role: "member" }),
      waitForBackend(db, "PgSleep").then(() =>
        changeMemberRole(db, { actor: session(b), workspaceId, userId: a, role: "member" }),
      ),
    ]);
    expect(results[0]?.status).toBe("fulfilled");
    expect(results[1]?.status === "rejected" && results[1].reason).toBeInstanceOf(Forbidden);
  } finally {
    await db.execute(sql`DROP TRIGGER test_slow_member ON member`);
    await db.execute(sql`DROP FUNCTION test_slow_member()`);
  }
  const roles = await db
    .select({ userId: member.userId, role: member.role })
    .from(member)
    .where(and(eq(member.organizationId, workspaceId), eq(member.role, "admin")));
  expect(roles.map((r) => r.userId)).toEqual([a]);
});
