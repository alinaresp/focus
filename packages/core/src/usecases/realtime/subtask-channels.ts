// Canales `task:` de las subtareas a las que alcanza un evento de su padre (TRD §8): transferir,
// enviar a la papelera o restaurar una tarea cambia también sus subtareas, pero el evento solo lleva
// el id del padre. Quien está suscrito solo a una de ellas recibe `task.parent_changed`, que decide
// `filterRecipients`.
import { eq } from "drizzle-orm";
import { tasks } from "../../db/schema/work";
import type { StoredEvent } from "../../events/outbox";
import { changesSubtasks } from "../../realtime/channels";
import { type ChannelName, taskChannel } from "../../realtime/protocol";
import { readUseCase } from "../define";

export const subtaskChannels = readUseCase(
  "realtime.subtaskChannels",
  async (tx, input: { event: StoredEvent }): Promise<ChannelName[]> => {
    const { event } = input;
    if (event.taskId === null || !changesSubtasks(event)) return [];
    const rows = await tx
      .select({ id: tasks.id })
      .from(tasks)
      .where(eq(tasks.parentId, event.taskId));
    return rows.map((row) => taskChannel(row.id));
  },
);
