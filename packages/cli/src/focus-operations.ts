// La sesión de foco de la cuenta, para el CLI y el servidor MCP (PRD §10).
import type { FocusSession, FocusState } from "./clock";
import { CliError, EXIT } from "./errors";
import { workspaceIdOf } from "./refs";
import { parseKey, type Session } from "./session";
import { noTask } from "./task-ref";

export const focusStatus = (session: Session) => session.focus((api) => api.focus.status.query());

/** Nombrar una tarea exige además poder leerla. */
const about = (task: string | undefined) =>
  task === undefined ? {} : { missing: noTask(task), alsoRead: true as const };

export const startFocus = (
  session: Session,
  {
    kind,
    task,
    minutes,
  }: { kind: "focus" | "break"; task?: string | undefined; minutes?: number | undefined },
) =>
  session.focus(
    (api) =>
      api.focus.start.mutate({
        kind,
        ...(task === undefined ? {} : { taskId: task }),
        ...(minutes === undefined ? {} : { minutes }),
      }),
    about(task),
  );

/** Una sesión que acabó, con los minutos y la tarea que dice el servidor: el acceso a ella pudo
 * perderse mientras tanto. */
export function closed({ id, kind, plannedMinutes }: FocusSession, { ended }: FocusState) {
  const known = ended?.id === id ? ended : null;
  return { id, kind, plannedMinutes, elapsedMs: known?.ms ?? null, task: known?.task ?? null };
}

export async function stopFocus(session: Session, discard: boolean) {
  // Se detiene la que se ha visto: si entre medias empieza otra, esa no se toca.
  const { session: active } = await focusStatus(session);
  if (active === null) {
    throw new CliError(EXIT.notFound, "No hay ninguna sesión en marcha.", "no_focus_session");
  }
  const target = { sessionId: active.id };
  const now = await session.focus((api) =>
    discard ? api.focus.discard.mutate(target) : api.focus.stop.mutate(target),
  );
  return { active, result: { discarded: discard, session: closed(active, now), now } };
}

export interface FocusRange {
  days?: 1 | 7 | undefined;
  from?: string | undefined;
  to?: string | undefined;
  workspace?: string | undefined;
  task?: string | undefined;
}

/** Qué sesiones se piden y con qué contexto se pregunta por ellas. */
export async function focusRange(opened: Session, options: FocusRange) {
  const { days, from, to, workspace, task } = options;
  const session = workspace === undefined ? opened : opened.within(parseKey(workspace));
  const workspaceId = workspace === undefined ? null : await workspaceIdOf(session);
  const range = {
    ...(days === undefined ? {} : { days }),
    ...(from === undefined ? {} : { from }),
    ...(to === undefined ? {} : { to }),
    ...(workspaceId === null ? {} : { workspaceId }),
    ...(task === undefined ? {} : { taskId: task }),
  };
  return { session, range, context: about(task) };
}

export async function focusStats(opened: Session, options: FocusRange) {
  const { session, range, context } = await focusRange(opened, options);
  return session.focus((api) => api.focus.stats.query(range), context);
}
