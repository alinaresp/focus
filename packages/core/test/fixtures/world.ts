// Mundo estándar de TESTING-ADVERSARIAL §2: dos workspaces, FOC y OTR. En FOC, un owner, un admin,
// un member y tres guests con grant (view de proyecto, comment de tarea, edit de proyecto); en OTR,
// una cuenta que no es miembro de FOC. Proyectos y tareas aún no existen (llegan en F1): los grants
// apuntan a ids fijos que F1 convertirá en recursos reales (registrados en `grant_targets`). Hay
// una invitación pendiente de `outsider` a FOC. Los tokens llegan con F2-T06.
import { sql } from "drizzle-orm";
import type { GrantLevel, GrantResourceType, MemberRole } from "../../src/auth/roles";
import { invitation, member, organization, user } from "../../src/db/schema/auth";
import { grants } from "../../src/db/schema/grants";
import type { TestDb } from "../db";
import { addGrantTargets } from "../grant-targets";

export const WORLD_RESOURCES = {
  project: "0190a000-0000-7000-8000-000000000001",
  task: "0190a000-0000-7000-8000-000000000002",
} as const;

/** Recursos sin grants: otro proyecto de Foco y uno del workspace Otro. */
export const SPARE_RESOURCES = {
  focProject: "0190a000-0000-7000-8000-000000000003",
  otrProject: "0190a000-0000-7000-8000-000000000004",
} as const;

const PEOPLE = {
  owner: { role: "owner" },
  admin: { role: "admin" },
  member: { role: "member" },
  guestView: { role: "guest", grant: ["project", "view"] },
  guestComment: { role: "guest", grant: ["task", "comment"] },
  guestEdit: { role: "guest", grant: ["project", "edit"] },
} as const satisfies Record<
  string,
  { role: MemberRole; grant?: readonly [GrantResourceType, GrantLevel] }
>;

export type WorldPerson = keyof typeof PEOPLE | "outsider";

export async function createWorld(db: TestDb) {
  const people = Object.fromEntries(
    await Promise.all(
      [...Object.keys(PEOPLE), "outsider"].map(async (name) => {
        const handle = name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
        const [row] = await db
          .insert(user)
          .values({ name, email: `${handle}@foco.test`, handle, emailVerified: true })
          .returning({ id: user.id });
        return [name, row!.id] as const;
      }),
    ),
  ) as Record<WorldPerson, string>;

  // Workspace y owner en la misma transacción: la base exige el owner al confirmar.
  const { foc, otr } = await db.transaction(async (tx) => {
    const [foc, otr] = await tx
      .insert(organization)
      .values([
        { name: "Foco", slug: "foco", key: "FOC" },
        { name: "Otro", slug: "otro", key: "OTR" },
      ])
      .returning({ id: organization.id });
    for (const [name, spec] of Object.entries(PEOPLE)) {
      const userId = people[name as WorldPerson];
      await tx.insert(member).values({ organizationId: foc!.id, userId, role: spec.role });
      if ("grant" in spec) {
        const [resourceType, level] = spec.grant;
        await tx.insert(grants).values({
          userId,
          workspaceId: foc!.id,
          resourceType,
          resourceId: WORLD_RESOURCES[resourceType],
          level,
          grantedBy: people.owner,
        });
      }
    }
    await tx
      .insert(member)
      .values({ organizationId: otr!.id, userId: people.outsider, role: "owner" });
    return { foc: foc!, otr: otr! };
  });

  await addGrantTargets(db, [
    { resourceType: "project", resourceId: WORLD_RESOURCES.project, workspaceId: foc.id },
    { resourceType: "task", resourceId: WORLD_RESOURCES.task, workspaceId: foc.id },
    { resourceType: "project", resourceId: SPARE_RESOURCES.focProject, workspaceId: foc.id },
    { resourceType: "project", resourceId: SPARE_RESOURCES.otrProject, workspaceId: otr.id },
  ]);
  // Invitación pendiente de `outsider` a Foco como member, de parte del owner.
  const [pending] = await db
    .insert(invitation)
    .values({
      organizationId: foc.id,
      email: "outsider@foco.test",
      role: "member",
      status: "pending",
      expiresAt: sql`now() + interval '7 days'` as unknown as Date,
      inviterId: people.owner,
    })
    .returning({ id: invitation.id });

  return {
    people,
    workspaces: { foc: foc.id, otr: otr.id },
    resources: WORLD_RESOURCES,
    spare: SPARE_RESOURCES,
    invitations: { outsiderToFoc: pending!.id },
  };
}

export type World = Awaited<ReturnType<typeof createWorld>>;
