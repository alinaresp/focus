// Fijar los asignados de una tarea (PRD §7.2): quien tiene `task.write`. Solo se asigna a quien
// puede leer la tarea; cualquier otro id (de otro workspace, sin grant que la cubra, inventado o mal
// formado) no existe (idor.set-assignees-non-member), tampoco si ya estaba asignado y perdió el
// acceso. Quitar a alguien no exige que lo conserve.
// Con `add` y `remove` se cambia solo a esas personas sobre la lista del momento, con la tarea
// bloqueada: quien marca a una no deshace lo que otro acaba de asignar.
import { and, eq, inArray } from "drizzle-orm";
import { type Actor, can } from "../../auth/can";
import { taskAssignees } from "../../db/schema/work";
import { Invalid, NotFound } from "../../errors";
import { eventActor } from "../../events/actor";
import { uuidOrNull } from "../../schemas/id";
import { MAX_ASSIGNEES } from "../../work/task-limits";
import { writableTask } from "../../work/tasks";
import { NothingChanged, writeUseCase } from "../define";

function idsOf(raws: readonly string[]): Set<string> {
  if (raws.length > MAX_ASSIGNEES * 2) throw new Invalid("too_many", ["userIds"]);
  const ids = new Set<string>();
  for (const raw of raws) {
    const id = uuidOrNull(raw)?.toLowerCase();
    if (id === undefined) throw new NotFound("user");
    ids.add(id);
  }
  return ids;
}

export const setAssignees = writeUseCase(
  "tasks.set-assignees",
  async (
    { tx, emit },
    input: { actor: Actor; taskId: string } & (
      { userIds: readonly string[] } | { add: readonly string[]; remove: readonly string[] }
    ),
    // Sin la lista que había: quien puede escribir puede no poder leer (un token con solo `write`).
  ): Promise<{ changed: boolean }> => {
    const whole = "userIds" in input;
    const asked = idsOf(whole ? input.userIds : input.add);
    const dropped = idsOf(whole ? [] : input.remove);

    const task = await writableTask(tx, input.actor, input.taskId);
    const current = new Set(
      (
        await tx
          .select({ userId: taskAssignees.userId })
          .from(taskAssignees)
          .where(eq(taskAssignees.taskId, task.taskId))
      ).map((row) => row.userId),
    );
    const wanted = whole ? asked : new Set([...current, ...asked]);
    for (const id of dropped) wanted.delete(id);
    if (wanted.size > MAX_ASSIGNEES) throw new Invalid("too_many", ["userIds"]);
    const added = [...wanted].filter((id) => !current.has(id));
    const removed = [...current].filter((id) => !wanted.has(id));
    // Toda la lista pedida, no solo las altas: quien perdió el acceso no sigue asignado por
    // quedarse en ella (se le quita omitiéndolo). Con `add`, los que se añaden.
    for (const userId of whole ? wanted : asked) {
      const sees = await can(
        tx,
        { via: "session", userId, activeWorkspaceId: null },
        "task.read",
        task,
      );
      if (!sees) throw new NotFound("user");
    }
    if (added.length === 0 && removed.length === 0) {
      throw new NothingChanged({ changed: false });
    }
    if (removed.length > 0) {
      await tx
        .delete(taskAssignees)
        .where(and(eq(taskAssignees.taskId, task.taskId), inArray(taskAssignees.userId, removed)));
    }
    if (added.length > 0) {
      await tx
        .insert(taskAssignees)
        .values(added.map((userId) => ({ taskId: task.taskId, userId })));
    }
    await emit({
      type: "task.assignees_changed",
      workspaceId: task.workspaceId,
      projectId: task.projectId,
      boardId: task.boardId,
      taskId: task.taskId,
      actor: eventActor(input.actor),
      payload: { title: task.title, added, removed },
    });
    return { changed: true };
  },
);
