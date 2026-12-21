// Mundo estándar de TESTING-ADVERSARIAL §2: dos workspaces, FOC y OTR. En FOC, un owner, un admin,
// un member y tres guests con grant (view de proyecto, comment de tarea, edit de proyecto); en OTR,
// una cuenta que no es miembro de FOC. Proyectos y tareas aún no existen (llegan en F1): los grants
// apuntan a ids fijos que F1 convertirá en recursos reales. Los tokens llegan con F2-T06.
import type { GrantLevel, GrantResourceType, MemberRole } from "../../src/auth/roles";
import { member, organization, user } from "../../src/db/schema/auth";
import { grants } from "../../src/db/schema/grants";
import type { TestDb } from "../db";

export const WORLD_RESOURCES = {
  project: "0190a000-0000-7000-8000-000000000001",
  task: "0190a000-0000-7000-8000-000000000002",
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

  const [foc, otr] = await db
    .insert(organization)
    .values([
      { name: "Foco", slug: "foco", key: "FOC" },
      { name: "Otro", slug: "otro", key: "OTR" },
    ])
    .returning({ id: organization.id });

  for (const [name, spec] of Object.entries(PEOPLE)) {
    const userId = people[name as WorldPerson];
    await db.insert(member).values({ organizationId: foc!.id, userId, role: spec.role });
    if ("grant" in spec) {
      const [resourceType, level] = spec.grant;
      await db.insert(grants).values({
        userId,
        workspaceId: foc!.id,
        resourceType,
        resourceId: WORLD_RESOURCES[resourceType],
        level,
        grantedBy: people.owner,
      });
    }
  }
  await db
    .insert(member)
    .values({ organizationId: otr!.id, userId: people.outsider, role: "owner" });

  return { people, workspaces: { foc: foc!.id, otr: otr!.id }, resources: WORLD_RESOURCES };
}

export type World = Awaited<ReturnType<typeof createWorld>>;
