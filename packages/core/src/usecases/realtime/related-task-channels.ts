// Canales `task:` a los que alcanza un evento que no pasa por ellos (TRD §8): el de la tarea de un foco
// terminado, cuyo tiempo dedicado cambia; el de la tarea padre, que muestra sus subtareas; y, al
// transferir una tarea, enviarla a la papelera o restaurarla, los de sus subtareas, que cambian con
// ella. Reciben un aviso sin contenido, que decide `filterRecipients`.
import { and, eq, isNotNull } from "drizzle-orm";
import { tasks } from "../../db/schema/work";
import type { StoredEvent } from "../../events/outbox";
import { changesSubtasks, changesTaskTime, isFocusEvent } from "../../realtime/channels";
import { type ChannelName, taskChannel } from "../../realtime/protocol";
import { readUseCase } from "../define";

export const relatedTaskChannels = readUseCase(
  "realtime.relatedTaskChannels",
  async (tx, input: { event: StoredEvent }): Promise<ChannelName[]> => {
    const { event } = input;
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
