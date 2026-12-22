// Lo público de una persona (nombre, handle, avatar) y quién puede leer un proyecto o una tarea
// (`resource.people`, PRD §5.2): el equipo del workspace y los guests con un grant que lo cubre. Es
// la regla de lectura de `can()` en una consulta, para listas que se ofrecen; quien elige a alguien
// de ellas lo vuelve a comprobar.
import { and, asc, eq, exists, inArray, ne, or, sql } from "drizzle-orm";
import type { Tx } from "../db/client";
import { member, user } from "../db/schema/auth";
import { grants } from "../db/schema/grants";

export interface TaskPerson {
  userId: string;
  name: string;
  handle: string;
  image: string | null;
}

export const personFields = {
  userId: user.id,
  name: user.name,
  handle: user.handle,
  image: user.image,
};

/** Lo público de unas personas, por handle: los asignados de lo que se devuelve. */
export async function peopleOf(tx: Tx, userIds: readonly string[]): Promise<TaskPerson[]> {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return [];
  return tx.select(personFields).from(user).where(inArray(user.id, ids)).orderBy(asc(user.handle));
}

/** `taskIds`: la tarea y su padre, para contar también los grants de tarea. */
export async function readersOf(
  tx: Tx,
  where: { workspaceId: string; projectId: string },
  taskIds: readonly string[] = [],
): Promise<TaskPerson[]> {
  const onProject = and(eq(grants.resourceType, "project"), eq(grants.resourceId, where.projectId));
  const covering =
    taskIds.length === 0
      ? onProject
      : or(
          onProject,
          and(eq(grants.resourceType, "task"), inArray(grants.resourceId, [...taskIds])),
        );
  return tx
    .select(personFields)
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(
      and(
        eq(member.organizationId, where.workspaceId),
        or(
          ne(member.role, "guest"),
          exists(
            tx
              .select({ one: sql`1` })
              .from(grants)
              .where(
                and(
                  eq(grants.userId, member.userId),
                  eq(grants.workspaceId, where.workspaceId),
                  covering,
                ),
              ),
          ),
        ),
      ),
    )
    .orderBy(asc(user.handle));
}
