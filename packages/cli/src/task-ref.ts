// Una tarea por lo que se escribe: su clave (`FOC-42`), que ya dice su workspace aunque el activo sea
// otro (PRD §5.6), o su UUID.
import { fromReason } from "./errors";
import type { Io } from "./io";
import { plain } from "./output";
import { openSession, type Outputs, type Session } from "./session";

export type Task = Outputs["tasks"]["get"];

export const REF = "clave (FOC-42) o id";
export const noTask = (ref: string): string =>
  `No existe la tarea ${plain(ref)} o no tienes acceso.`;
const keyOf = (ref: string) => /^([A-Za-z]{2,5})-\d+$/.exec(ref.trim())?.[1]?.toUpperCase();

export async function sessionFor(io: Io, ref: string): Promise<Session> {
  const session = await openSession(io);
  const key = keyOf(ref);
  // Un id se busca sin decir workspace: el activo puede ser otro, o haber dejado de existir.
  return session.within(key ?? null);
}

export const getTask = (session: Session, ref: string): Promise<Task> =>
  session.read((api) => api.tasks.get.query({ taskId: ref }), noTask(ref));

/** La tarea para cambiarla, con la sesión en su workspace aunque se nombrara por su id. Las opciones
 * de quien no puede escribir vienen vacías: se dice por qué en vez de que no existe lo que buscaba. */
export async function editable(io: Io, ref: string): Promise<{ session: Session; found: Task }> {
  const opened = await sessionFor(io, ref);
  const found = await getTask(opened, ref);
  const session = opened.within(keyOf(found.key) ?? null);
  if (!found.allowed.write) {
    const { token } = await session.current();
    if (!token.scopes.includes("write")) throw fromReason("scope_missing", "write");
    if (found.trashed) throw fromReason("task_trashed");
    if (found.archived) throw fromReason("project_archived");
    throw fromReason("forbidden");
  }
  return { session, found };
}
