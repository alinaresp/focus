// Canales `task:` a los que alcanza un evento que no pasa por ellos (TRD §8): el de la tarea de un foco
// terminado, cuyo tiempo dedicado cambia; el de la tarea padre, que muestra sus subtareas; y, al
// transferir una tarea, enviarla a la papelera o restaurarla, los de sus subtareas, que cambian con
// ella. Archivar o desarchivar un proyecto alcanza a sus tareas, y como pueden ser miles, solo a las que
// alguien está mirando (`open`). Reciben un aviso sin contenido, que decide `filterRecipients`.
import { and, eq, isNotNull } from "drizzle-orm";
import { tasks } from "../../db/schema/work";
import type { StoredEvent } from "../../events/outbox";
import {
  changesProjectTasks,
  changesSubtasks,
  changesTaskTime,
  isFocusEvent,
} from "../../realtime/channels";
import { type ChannelName, parseChannel, taskChannel } from "../../realtime/protocol";
import { resolveChannels } from "../../realtime/resolve";
import { readUseCase } from "../define";

export const relatedTaskChannels = readUseCase(
  "realtime.relatedTaskChannels",
  async (
    tx,
    input: {
      event: StoredEvent;
      /** Los canales con alguien suscrito ahora; se piden solo si hacen falta. */
      open: () => readonly string[];
    },
  ): Promise<ChannelName[]> => {
    const { event, open } = input;
    if (changesProjectTasks(event)) {
      const watched = open().filter((name) => parseChannel(name)?.kind === "task");
      if (watched.length === 0) return [];
      const resources = await resolveChannels(tx, watched);
      return watched.filter((name) => {
        const resource = resources.get(name);
        return resource?.kind === "task" && resource.projectId === event.projectId;
      });
    }
    if (event.taskId === null) return [];
    if (isFocusEvent(event)) return changesTaskTime(event) ? [taskChannel(event.taskId)] : [];
    const parent = await tx
      .select({ id: tasks.parentId })
      .from(tasks)
      .where(and(eq(tasks.id, event.taskId), isNotNull(tasks.parentId)));
    const children = changesSubtasks(event)
      ? await tx.select({ id: tasks.id }).from(tasks).where(eq(tasks.parentId, event.taskId))
      : [];
    return [...parent, ...children].flatMap(({ id }) => (id === null ? [] : [taskChannel(id)]));
  },
);
