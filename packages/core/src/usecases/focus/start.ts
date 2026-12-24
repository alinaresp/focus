// Iniciar una sesión de foco (con o sin tarea) o un descanso (PRD §10). Una sola activa por cuenta:
// el índice único de la base decide entre dos inicios a la vez (adv.pomodoro.concurrent-start).
// Ligarla a una tarea exige poder leerla; una sin acceso no existe.
import type { Actor } from "../../auth/can";
import { Conflict, Forbidden, Invalid } from "../../errors";
import { eventActor } from "../../events/actor";
import { stepAfter } from "../../focus/cycle";
import { finishedAt } from "../../focus/elapsed";
import {
  closeSession,
  focusAccount,
  lastInCycle,
  lockActiveSession,
  nowAfter,
  openSession,
  serverNow,
} from "../../focus/session";
import { focusSettings } from "../../focus/settings";
import { type FocusState, focusState } from "../../focus/state";
import { taskToFocus } from "../../focus/task";
import { sessionMinutes, type SessionKind } from "../../focus/values";
import { writeUseCase } from "../define";

export const startFocus = writeUseCase(
  "focus.start",
  async (
    ctx,
    input: {
      actor: Actor;
      kind: SessionKind;
      /** UUID o clave; solo en un foco. */
      taskId?: string;
      /** Por defecto, los de los ajustes para lo que toca del ciclo. */
      minutes?: number;
    },
  ): Promise<FocusState> => {
    const { tx } = ctx;
    const { actor, kind } = input;
    if (input.minutes !== undefined && !sessionMinutes.safeParse(input.minutes).success) {
      throw new Invalid("minutes_invalid", ["minutes"]);
    }
    if (kind === "break" && input.taskId !== undefined) {
      throw new Invalid("break_with_task", ["taskId"]);
    }
    const userId = await focusAccount(tx, actor);
    // Se dice antes de buscarla: la respuesta es la misma exista o no.
    if (input.taskId !== undefined && actor.via === "token" && !actor.scopes.includes("read")) {
      throw new Forbidden("task", "task.read");
    }
    const active = await lockActiveSession(tx, userId);
    if (active !== null) {
      const now = await nowAfter(tx, active);
      const finished = finishedAt(active, now);
      if (finished === null) throw new Conflict("focus_active");
      // Llegó a cero y el worker aún no la ha cerrado: se cierra aquí, en su instante.
      await closeSession(ctx, active, "completed", finished, { userId, client: "system" });
    }

    const task = input.taskId === undefined ? null : await taskToFocus(tx, actor, input.taskId);
    const now = await serverNow(tx);
    const step = stepAfter(
      await lastInCycle(tx, userId, now),
      kind,
      await focusSettings(tx, userId),
    );
    const opened = await openSession(ctx, {
      userId,
      kind,
      cycleIndex: step.cycleIndex,
      minutes: input.minutes ?? step.minutes,
      task,
      at: now,
      actor: eventActor(actor),
    });
    if (opened === null) throw new Conflict("focus_active");
    return focusState(tx, actor);
  },
);
