// Los tableros de un workspace con su ruta. Sin `"use client"`: también lo usan las páginas del
// servidor.
import type { WorkspaceStructure } from "@foco/core";
import type { BoardLink } from "../board/last-board";
import { boardPath } from "./paths";

/** En el orden de la barra lateral; los de proyectos archivados, solo si se piden. */
export function boardLinks(
  structure: WorkspaceStructure,
  { archived = false }: { archived?: boolean } = {},
): BoardLink[] {
  return structure.projects
    .filter((project) => archived || !project.archived)
    .flatMap((project) =>
      [...project.boards, ...project.folders.flatMap((folder) => folder.boards)].map((board) => ({
        path: boardPath(structure.slug, project.slug, board.slug),
        name: board.name,
      })),
    );
}
