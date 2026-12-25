// Crear un tablero (PRD §7.1): owner, admin y member (`structure.create`), en un proyecto y, si se
// indica, en una de sus carpetas; una carpeta de otro proyecto no existe para él
// (idor.board-in-folder-of-other-project). Nace con una columna de cada categoría
// (DEFAULT_COLUMNS) y va al final de su carpeta o de la raíz del proyecto.
import { and, desc, eq, isNull, like } from "drizzle-orm";
import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";
import { type Actor, authorize } from "../../auth/can";
import { boards, columns } from "../../db/schema/work";
import { Conflict, Invalid } from "../../errors";
import { eventActor } from "../../events/actor";
import { structureName } from "../../schemas/structure";
import { DEFAULT_COLUMNS } from "../../work/default-columns";
import {
  lockSiblingPositions,
  requireDeclaredWorkspace,
  resolveFolderIn,
  resolveProject,
} from "../../work/resolve";
import { insertWithFreeSlug } from "../../work/slug";
import { writeUseCase } from "../define";

export const createBoard = writeUseCase(
  "boards.create",
  async (
    { tx, emit },
    input: { actor: Actor; projectId: string; folderId?: string | null; name: string },
  ): Promise<{ boardId: string; slug: string }> => {
    const project = await resolveProject(tx, input.projectId, "share");
    requireDeclaredWorkspace(input.actor, project, "project");
    await authorize(tx, input.actor, "structure.create", project);
    if (project.archived) throw new Conflict("project_archived");
    const name = structureName.safeParse(input.name);
    if (!name.success) throw new Invalid("name_invalid", ["name"]);
    const folderId =
      input.folderId === undefined || input.folderId === null
        ? null
        : await resolveFolderIn(tx, project.projectId, input.folderId, "share");

    await lockSiblingPositions(tx, project.projectId);
    const [last] = await tx
      .select({ position: boards.position })
      .from(boards)
      .where(
        and(
          eq(boards.projectId, project.projectId),
          folderId === null ? isNull(boards.folderId) : eq(boards.folderId, folderId),
        ),
      )
      .orderBy(desc(boards.position))
      .limit(1);
    const position = generateKeyBetween(last?.position ?? null, null);
    const { value: boardId, slug } = await insertWithFreeSlug(tx, {
      name: name.data,
      fallback: "tablero",
      taken: async (prefix) =>
        (
          await tx
            .select({ slug: boards.slug })
            .from(boards)
            .where(and(eq(boards.projectId, project.projectId), like(boards.slug, `${prefix}%`)))
        ).map((row) => row.slug),
      insert: async (savepoint, slug) => {
        const [row] = await savepoint
          .insert(boards)
          .values({
            workspaceId: project.workspaceId,
            projectId: project.projectId,
            folderId,
            name: name.data,
            slug,
            position,
          })
          .returning({ id: boards.id });
        return row!.id;
      },
    });
    const keys = generateNKeysBetween(null, null, DEFAULT_COLUMNS.length);
    const created = await tx
      .insert(columns)
      .values(DEFAULT_COLUMNS.map((column, i) => ({ boardId, ...column, position: keys[i]! })))
      .returning({
        id: columns.id,
        name: columns.name,
        category: columns.category,
        position: columns.position,
      });
    created.sort((a, b) => (a.position < b.position ? -1 : 1));
    await emit({
      type: "board.created",
      workspaceId: project.workspaceId,
      projectId: project.projectId,
      boardId,
      actor: eventActor(input.actor),
      payload: {
        name: name.data,
        slug,
        folderId,
        columns: created.map((column) => ({
          columnId: column.id,
          name: column.name,
          category: column.category as (typeof DEFAULT_COLUMNS)[number]["category"],
        })),
      },
    });
    return { boardId, slug };
  },
);
