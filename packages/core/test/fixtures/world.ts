// Mundo estándar de TESTING-ADVERSARIAL §2: dos workspaces, FOC y OTR. En FOC, un owner, un admin,
// un member y tres guests con grant (view de proyecto, comment de tarea, edit de proyecto); en OTR,
// una cuenta que no es miembro de FOC. Hay una invitación pendiente de `outsider` a FOC. Los tokens
// llegan con F2-T06.
//
// Trabajo (F1): en FOC, el proyecto «Producto» (el de los grants de proyecto) con el tablero
// «Tablero» fuera de carpetas y la carpeta «Lanzamiento» con el tablero «Campaña»; la tarea de los
// grants de tarea («Portada», en «Tablero») tiene una subtarea. «Interno» es otro proyecto de FOC,
// sin grants, y «Ajeno» el de OTR. Cada tablero tiene una columna por categoría.
import { sql } from "drizzle-orm";
import type { GrantLevel, GrantResourceType, MemberRole } from "../../src/auth/roles";
import { invitation, member, organization, user } from "../../src/db/schema/auth";
import { grants } from "../../src/db/schema/grants";
import type { Db } from "../../src/db/client";
import { addBoard, addFolder, addProject, addTask } from "../work";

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

export async function createWorld(db: Db) {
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

  const work = await createWork(db, foc.id, otr.id);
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
    work,
  };
}

async function createWork(db: Db, foc: string, otr: string) {
  await addProject(db, {
    workspaceId: foc,
    id: WORLD_RESOURCES.project,
    name: "Producto",
    slug: "producto",
  });
  const tablero = await addBoard(db, {
    workspaceId: foc,
    projectId: WORLD_RESOURCES.project,
    name: "Tablero",
    slug: "tablero",
  });
  const lanzamiento = await addFolder(db, {
    projectId: WORLD_RESOURCES.project,
    name: "Lanzamiento",
  });
  const campana = await addBoard(db, {
    workspaceId: foc,
    projectId: WORLD_RESOURCES.project,
    folderId: lanzamiento,
    name: "Campaña",
    slug: "campana",
    position: "a1",
  });
  const portada = await addTask(db, {
    workspaceId: foc,
    boardId: tablero.boardId,
    columnId: tablero.columns.not_started,
    id: WORLD_RESOURCES.task,
    title: "Portada",
  });
  const texto = await addTask(db, {
    workspaceId: foc,
    boardId: tablero.boardId,
    columnId: tablero.columns.active,
    title: "Texto",
  });
  const boceto = await addTask(db, {
    workspaceId: foc,
    boardId: tablero.boardId,
    columnId: tablero.columns.not_started,
    parentId: portada.id,
    title: "Boceto",
  });
  const anuncio = await addTask(db, {
    workspaceId: foc,
    boardId: campana.boardId,
    columnId: campana.columns.not_started,
    title: "Anuncio",
  });

  await addProject(db, {
    workspaceId: foc,
    id: SPARE_RESOURCES.focProject,
    name: "Interno",
    slug: "interno",
  });
  const interno = await addBoard(db, {
    workspaceId: foc,
    projectId: SPARE_RESOURCES.focProject,
    name: "General",
    slug: "general",
  });
  const nomina = await addTask(db, {
    workspaceId: foc,
    boardId: interno.boardId,
    columnId: interno.columns.not_started,
    title: "Nómina",
  });

  await addProject(db, {
    workspaceId: otr,
    id: SPARE_RESOURCES.otrProject,
    name: "Ajeno",
    slug: "ajeno",
  });
  const ajeno = await addBoard(db, {
    workspaceId: otr,
    projectId: SPARE_RESOURCES.otrProject,
    name: "General",
    slug: "general",
  });
  const factura = await addTask(db, {
    workspaceId: otr,
    boardId: ajeno.boardId,
    columnId: ajeno.columns.not_started,
    title: "Factura",
  });

  return {
    folders: { lanzamiento },
    boards: { tablero, campana, interno, ajeno },
    tasks: { portada, texto, boceto, anuncio, nomina, factura },
  };
}

export type World = Awaited<ReturnType<typeof createWorld>>;
