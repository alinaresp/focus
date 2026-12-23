// Canales por los que llega lo que pasa en un workspace a quien lo mira.
import type { WorkspaceStructure } from "@foco/core";
import { type ChannelName, projectChannel, wsChannel } from "@foco/core/realtime-protocol";

/** De sobra bajo los 50 canales por socket (TRD §8). */
const MAX_PROJECTS = 20;

/** Un guest no puede oír el canal del workspace: oye los proyectos que ve, primero el que tiene
 * abierto (`current`, su dirección). */
export function workspaceChannels(
  structure: WorkspaceStructure,
  current?: string | undefined,
): ChannelName[] {
  if (structure.role !== "guest") return [wsChannel(structure.workspaceId)];
  return structure.projects
    .toSorted((a, b) => Number(b.slug === current) - Number(a.slug === current))
    .slice(0, MAX_PROJECTS)
    .map((project) => projectChannel(project.projectId));
}
