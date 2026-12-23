// Quiénes de estas cuentas pueden leer hoy el canal, con lo público de cada una (nombre, handle y
// avatar), para la presencia (TRD §8). El worker la enseña solo a quien sale aquí, y solo de quien
// sale aquí: quien perdió el acceso ni la ve ni aparece. Que quien lee un recurso vea a los demás es
// `resource.people` (PRD §5.2).
import { loadReadAccess } from "../../auth/read-access";
import { resolveChannels } from "../../realtime/resolve";
import { peopleOf, type TaskPerson } from "../../work/people";
import { readUseCase } from "../define";

export const channelPeople = readUseCase(
  "realtime.channelPeople",
  async (tx, input: { channel: string; userIds: readonly string[] }): Promise<TaskPerson[]> => {
    const resource = (await resolveChannels(tx, [input.channel])).get(input.channel);
    if (resource === undefined) return [];
    const access = await loadReadAccess(tx, input.userIds, [resource.workspaceId]);
    return peopleOf(
      tx,
      input.userIds.filter((userId) => access.reads(userId, resource)),
    );
  },
);
