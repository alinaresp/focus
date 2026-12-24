// Personas y tags por los que se puede filtrar un tablero (PRD §7.5): quien puede leer el proyecto,
// quien sigue asignado en él aunque ya no lo lea, y los tags que ve el actor. Quien filtra solo
// elige de aquí: un id que no está (ajeno, inventado o borrado) se descarta sin decir cuál de las
// tres cosas es (adv.url-filters-tampering). Exige leer el proyecto, como la lista.
import { and, eq, isNull } from "drizzle-orm";
import { type Actor, authorize } from "../../auth/can";
import { user } from "../../db/schema/auth";
import { taskAssignees, tasks } from "../../db/schema/work";
import { personFields, readersOf, type TaskPerson } from "../../work/people";
import { resolveBoard, resolveProject } from "../../work/resolve";
import { visibleTags } from "../../work/tag-visibility";
import { readUseCase } from "../define";

export interface TaskFilterOptions {
  people: TaskPerson[];
  /** De ellas, quienes leen el proyecto: a las que se puede asignar una tarea nueva. */
  readerIds: string[];
  tags: { tagId: string; name: string }[];
}

export const taskFilters = readUseCase(
  "tasks.filters",
  async (tx, input: { actor: Actor; boardId: string }): Promise<TaskFilterOptions> => {
    const board = await resolveBoard(tx, input.boardId);
    const project = await resolveProject(tx, board.projectId);
    await authorize(tx, input.actor, "project.read", project);
    const readers = await readersOf(tx, project);
    const people = new Map(readers.map((p) => [p.userId, p]));
    const assigned = await tx
      .selectDistinct(personFields)
      .from(taskAssignees)
      .innerJoin(tasks, eq(tasks.id, taskAssignees.taskId))
      .innerJoin(user, eq(user.id, taskAssignees.userId))
      .where(and(eq(tasks.boardId, board.boardId), isNull(tasks.deletedAt)));
    for (const person of assigned) people.set(person.userId, person);
    return {
      people: [...people.values()],
      readerIds: readers.map(({ userId }) => userId),
      tags: await visibleTags(tx, input.actor, project.workspaceId),
    };
  },
);
