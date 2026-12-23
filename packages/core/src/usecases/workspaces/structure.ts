// Estructura de un workspace por su dirección (FLUJO §7, DESIGN-SYSTEM §5): proyectos, carpetas y
// tableros para la barra lateral, y qué puede hacer allí quien mira, decidido por `can()`: crear y
// renombrar (`structure.create`) o archivar y borrar (`structure.manage`). Las pantallas solo
// muestran los controles que esto permite; cada acción vuelve a comprobarse en su caso de uso.
// Un guest solo ve los proyectos que le comparten (grant de proyecto): un grant de tarea no le
// enseña el tablero (TRD D50). Alguien de fuera o una dirección inexistente, 404.
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { type Actor, authorize, can } from "../../auth/can";
import { memberRole, type MemberRole } from "../../auth/roles";
import { member, organization } from "../../db/schema/auth";
import { grants } from "../../db/schema/grants";
import { boards, folders, projects } from "../../db/schema/work";
import { NotFound } from "../../errors";
import { readUseCase } from "../define";

export interface BoardNode {
  boardId: string;
  slug: string;
  name: string;
}

export interface FolderNode {
  folderId: string;
  name: string;
  boards: BoardNode[];
}

export interface ProjectNode {
  projectId: string;
  slug: string;
  name: string;
  archived: boolean;
  folders: FolderNode[];
  /** Tableros fuera de carpeta. */
  boards: BoardNode[];
}

export interface WorkspaceStructure {
  /** Quien mira. */
  userId: string;
  workspaceId: string;
  name: string;
  key: string;
  slug: string;
  role: MemberRole;
  allowed: { create: boolean; manage: boolean };
  /** El activo de la sesión (o `null`): si no es este, la web lo cambia al abrirlo. */
  seenActive: string | null;
  projects: ProjectNode[];
}

const SLUG_SHAPE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const workspaceStructure = readUseCase(
  "workspaces.structure",
  async (tx, input: { actor: Actor; slug: string }): Promise<WorkspaceStructure> => {
    const { actor } = input;
    if (!SLUG_SHAPE.test(input.slug)) throw new NotFound("workspace");
    const [row] = await tx
      .select({
        workspaceId: organization.id,
        name: organization.name,
        key: organization.key,
        slug: organization.slug,
      })
      .from(organization)
      .where(eq(organization.slug, input.slug));
    if (row === undefined) throw new NotFound("workspace");
    const workspace = { kind: "workspace" as const, workspaceId: row.workspaceId };
    await authorize(tx, actor, "workspace.read", workspace);
    if (actor.via !== "session" && actor.via !== "token") throw new NotFound("workspace");
    const [membership] = await tx
      .select({ role: member.role })
      .from(member)
      .where(and(eq(member.organizationId, row.workspaceId), eq(member.userId, actor.userId)));
    if (membership === undefined) throw new NotFound("workspace");
    const role = memberRole.parse(membership.role);

    const projectRows = await tx
      .select({
        projectId: projects.id,
        slug: projects.slug,
        name: projects.name,
        archivedAt: projects.archivedAt,
      })
      .from(projects)
      .where(
        and(
          eq(projects.workspaceId, row.workspaceId),
          role === "guest"
            ? sql`EXISTS (SELECT 1 FROM ${grants} WHERE ${grants.userId} = ${actor.userId}
                AND ${grants.workspaceId} = ${projects.workspaceId}
                AND ${grants.resourceType} = 'project' AND ${grants.resourceId} = ${projects.id})`
            : undefined,
        ),
      )
      .orderBy(sql`lower(${projects.name})`, asc(projects.id));
    const resourceOf = (projectId: string) => ({
      kind: "project" as const,
      workspaceId: row.workspaceId,
      projectId,
    });
    // Para el equipo, leer un proyecto depende del rol (y de los scopes de un token), no del
    // proyecto: una sola llamada a `can()` decide por todos. A un guest, `can()` confirma cada
    // proyecto con grant; el filtro SQL solo evita traer el resto.
    let visible: typeof projectRows = [];
    if (role !== "guest") {
      const first = projectRows[0];
      if (
        first !== undefined &&
        (await can(tx, actor, "project.read", resourceOf(first.projectId)))
      ) {
        visible = projectRows;
      }
    } else {
      for (const project of projectRows) {
        if (await can(tx, actor, "project.read", resourceOf(project.projectId)))
          visible.push(project);
      }
    }
    const ids = visible.map((project) => project.projectId);
    const folderRows =
      ids.length === 0
        ? []
        : await tx
            .select({ folderId: folders.id, projectId: folders.projectId, name: folders.name })
            .from(folders)
            .where(inArray(folders.projectId, ids))
            .orderBy(asc(folders.position), asc(folders.id));
    const boardRows =
      ids.length === 0
        ? []
        : await tx
            .select({
              boardId: boards.id,
              projectId: boards.projectId,
              folderId: boards.folderId,
              slug: boards.slug,
              name: boards.name,
            })
            .from(boards)
            .where(inArray(boards.projectId, ids))
            .orderBy(asc(boards.position), asc(boards.id));

    const node = (board: (typeof boardRows)[number]): BoardNode => ({
      boardId: board.boardId,
      slug: board.slug,
      name: board.name,
    });
    return {
      ...row,
      userId: actor.userId,
      role,
      seenActive: actor.activeWorkspaceId,
      allowed: {
        create: await can(tx, actor, "structure.create", workspace),
        manage: await can(tx, actor, "structure.manage", workspace),
      },
      projects: visible.map((project) => ({
        projectId: project.projectId,
        slug: project.slug,
        name: project.name,
        archived: project.archivedAt !== null,
        folders: folderRows
          .filter((folder) => folder.projectId === project.projectId)
          .map((folder) => ({
            folderId: folder.folderId,
            name: folder.name,
            boards: boardRows.filter((board) => board.folderId === folder.folderId).map(node),
          })),
        boards: boardRows
          .filter((board) => board.projectId === project.projectId && board.folderId === null)
          .map(node),
      })),
    };
  },
);
