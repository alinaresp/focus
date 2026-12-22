// Editar los campos de una tarea (PRD §7.2): título, descripción, prioridad, fechas y estimación.
// Quien tiene `task.write` sobre ella: owner, admin, member y guests con grant `edit` del proyecto o
// de la tarea (o de su padre). Ni en la papelera ni en un proyecto archivado.
import { eq } from "drizzle-orm";
import { type Actor, authorize } from "../../auth/can";
import { tasks } from "../../db/schema/work";
import { Conflict, Invalid, NotFound } from "../../errors";
import { eventActor } from "../../events/actor";
import { type TaskFields, scheduleProblem, taskFields } from "../../schemas/task";
import { resolveProject } from "../../work/resolve";
import { resolveTask, shortTime } from "../../work/tasks";
import { NothingChanged, writeUseCase } from "../define";

export const updateTask = writeUseCase(
  "tasks.update",
  async ({ tx, emit }, input: { actor: Actor; taskId: string; changes: TaskFields }) => {
    // Los datos se validan antes de tomar bloqueos: una entrada enorme no los retiene.
    const parsed = taskFields.safeParse(input.changes);
    if (!parsed.success) {
      throw new Invalid(
        "task_invalid",
        parsed.error.issues.map((issue) => String(issue.path[0])),
      );
    }
    const requested = Object.fromEntries(
      Object.entries(parsed.data).filter(([, value]) => value !== undefined),
    ) as typeof parsed.data;
    if (Object.keys(requested).length === 0) throw new Invalid("no_changes", []);

    const found = await resolveTask(tx, input.taskId);
    const project = await resolveProject(tx, found.projectId, "share");
    await authorize(tx, input.actor, "task.write", found);
    if (project.archived) throw new Conflict("project_archived");
    // Workspace → proyecto → tarea. Si entretanto pasó a otro proyecto, se reintenta desde fuera.
    const task = await resolveTask(tx, found.taskId, "no key update");
    if (task.projectId !== found.projectId) throw new Conflict("task_changed");
    if (task.trashed) throw new Conflict("task_trashed");

    const [stored] = await tx
      .select({
        title: tasks.title,
        descriptionMd: tasks.descriptionMd,
        priority: tasks.priority,
        startDate: tasks.startDate,
        startTime: tasks.startTime,
        dueDate: tasks.dueDate,
        dueTime: tasks.dueTime,
        estimateMinutes: tasks.estimateMinutes,
      })
      .from(tasks)
      .where(eq(tasks.id, task.taskId));
    if (stored === undefined) throw new NotFound("task");
    const current = {
      ...stored,
      startTime: shortTime(stored.startTime),
      dueTime: shortTime(stored.dueTime),
    };
    // Solo lo que de verdad cambia: guardar los mismos valores no escribe ni emite.
    const changes = Object.fromEntries(
      Object.entries(requested).filter(
        ([field, value]) => current[field as keyof typeof current] !== value,
      ),
    ) as typeof requested;
    if (Object.keys(changes).length === 0) throw new NothingChanged({ title: current.title });
    const schedule = {
      startDate: changes.startDate === undefined ? current.startDate : changes.startDate,
      startTime: changes.startTime === undefined ? current.startTime : changes.startTime,
      dueDate: changes.dueDate === undefined ? current.dueDate : changes.dueDate,
      dueTime: changes.dueTime === undefined ? current.dueTime : changes.dueTime,
    };
    const problem = scheduleProblem(schedule);
    if (problem !== null) throw new Invalid(problem, ["startDate", "dueDate"]);

    await tx.update(tasks).set(changes).where(eq(tasks.id, task.taskId));
    const title = changes.title ?? current.title;
    const { descriptionMd, ...rest } = changes;
    const summary =
      descriptionMd === undefined ? rest : { ...rest, descriptionChanged: true as const };
    await emit({
      type: "task.updated",
      workspaceId: task.workspaceId,
      projectId: task.projectId,
      boardId: task.boardId,
      taskId: task.taskId,
      actor: eventActor(input.actor),
      payload: { title, changes: summary },
    });
    return { title };
  },
);
