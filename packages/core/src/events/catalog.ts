// Catálogo de eventos de dominio (TRD §7). Cada tipo tiene el esquema Zod de su payload: `emit`
// valida antes de insertar y el worker vuelve a validar al leer del outbox. Cada tarea que crea un
// caso de uso de escritura añade aquí sus tipos.
import { z } from "zod";
import { grantLevel, grantResourceType, memberRole } from "../auth/roles";
import { focusSettingsChange, sessionKind, sessionMinutes } from "../focus/values";
import { columnCategory, taskPriority } from "../work/values";

export const ACTOR_CLIENTS = ["web", "cli", "mcp", "system", "automation"] as const;
export const actorClient = z.enum(ACTOR_CLIENTS);
export type ActorClient = z.infer<typeof actorClient>;

const uuid = z.uuid();

const workspaceKeyValue = z.string().regex(/^[A-Z]{2,5}$/);

const grantRef = z.strictObject({
  resourceType: grantResourceType,
  resourceId: uuid,
  level: grantLevel,
});

/** Una sesión de foco o un descanso en el momento del evento. `task` es nulo sin tarea; con ella,
 * quien ya no puede leerla lo recibe sin clave ni título (TRD §8). */
const focusSession = z.strictObject({
  sessionId: uuid,
  kind: sessionKind,
  plannedMinutes: sessionMinutes,
  cycleIndex: z.number().int().nonnegative(),
  elapsedMs: z.number().int().nonnegative(),
  task: z.strictObject({ key: z.string().min(1), title: z.string().min(1) }).nullable(),
});

/** Sin emails: los eventos del workspace llegan también a quien no puede verlos (PRD DP-06). */
export const eventPayloads = {
  "workspace.created": z.strictObject({ key: workspaceKeyValue, name: z.string().min(1) }),
  "workspace.renamed": z.strictObject({ name: z.string().min(1) }),
  /** El owner anterior pasa a admin y el admin elegido, a owner (PRD §6.3, DP-11). */
  "workspace.ownership_transferred": z.strictObject({ fromUserId: uuid, toUserId: uuid }),
  /** Único evento con `workspace_id` nulo fuera de `pomodoro.*`: sobrevive al borrado en cascada. */
  "workspace.deleted": z.strictObject({
    workspaceId: uuid,
    key: workspaceKeyValue,
    memberIds: z.array(uuid),
  }),
  "invitation.created": z.strictObject({
    invitationId: uuid,
    role: memberRole.exclude(["owner"]),
    grant: grantRef.nullable(),
    /** Invitaciones pendientes al mismo email que esta sustituye (se cancelan). */
    replacedIds: z.array(uuid),
  }),
  "invitation.canceled": z.strictObject({ invitationId: uuid }),
  "invitation.resent": z.strictObject({ invitationId: uuid }),
  "invitation.accepted": z.strictObject({ invitationId: uuid, userId: uuid }),
  "member.joined": z.strictObject({ userId: uuid, role: memberRole.exclude(["owner"]) }),
  "member.removed": z.strictObject({ userId: uuid, role: memberRole.exclude(["owner"]) }),
  "member.role_changed": z.strictObject({
    userId: uuid,
    from: memberRole.exclude(["owner"]),
    to: memberRole.exclude(["owner"]),
  }),
  "grant.created": z.strictObject({ userId: uuid, ...grantRef.shape }),
  /** Lo emitirá compartir (F3-T01); el worker ya corta con él las suscripciones (TRD §8). */
  "grant.revoked": z.strictObject({ userId: uuid, ...grantRef.omit({ level: true }).shape }),
  // Estructura (F1). El evento lleva `projectId` (y `boardId`, si es de un tablero) en sus columnas.
  "project.created": z.strictObject({ name: z.string().min(1), slug: z.string().min(1) }),
  "project.renamed": z.strictObject({ name: z.string().min(1) }),
  "project.archived": z.strictObject({}),
  "project.unarchived": z.strictObject({}),
  "folder.created": z.strictObject({ folderId: uuid, name: z.string().min(1) }),
  "folder.renamed": z.strictObject({ folderId: uuid, name: z.string().min(1) }),
  "folder.deleted": z.strictObject({ folderId: uuid }),
  "board.created": z.strictObject({
    name: z.string().min(1),
    slug: z.string().min(1),
    folderId: uuid.nullable(),
    columns: z.array(
      z.strictObject({ columnId: uuid, name: z.string().min(1), category: columnCategory }),
    ),
  }),
  "board.renamed": z.strictObject({ name: z.string().min(1) }),
  /** A otra carpeta del proyecto; `null`, fuera de todas. */
  "board.moved": z.strictObject({ folderId: uuid.nullable() }),
  "board.deleted": z.strictObject({}),
  "tag.created": z.strictObject({ tagId: uuid, name: z.string().min(1) }),
  "tag.renamed": z.strictObject({ tagId: uuid, name: z.string().min(1) }),
  "column.created": z.strictObject({
    columnId: uuid,
    name: z.string().min(1),
    category: columnCategory,
    position: z.string().min(1),
  }),
  "column.renamed": z.strictObject({ columnId: uuid, name: z.string().min(1) }),
  "column.moved": z.strictObject({ columnId: uuid, position: z.string().min(1) }),
  "column.category_changed": z.strictObject({ columnId: uuid, category: columnCategory }),
  "column.deleted": z.strictObject({
    columnId: uuid,
    targetColumnId: uuid.nullable(),
    movedTasks: z.number().int().nonnegative(),
  }),
  "task.created": z.strictObject({
    key: z.string().regex(/^[A-Z]{2,5}-[1-9]\d*$/),
    number: z.number().int().positive(),
    title: z.string().min(1),
    columnId: uuid,
    parentId: uuid.nullable(),
    position: z.string().min(1),
  }),
  // Solo los campos que cambiaron, con su valor nuevo (`null` si se borró); el título es el de
  // después del cambio. La descripción (hasta 20 000 grafemas) no viaja: con ella el mensaje podría
  // pasar de los 64 KB del socket (TRD §8); `descriptionChanged` pide a quien la muestra releerla.
  "task.updated": z.strictObject({
    title: z.string().min(1),
    changes: z
      .strictObject({
        title: z.string().min(1).optional(),
        descriptionChanged: z.literal(true).optional(),
        priority: taskPriority.optional(),
        startDate: z.string().nullable().optional(),
        startTime: z.string().nullable().optional(),
        dueDate: z.string().nullable().optional(),
        dueTime: z.string().nullable().optional(),
        estimateMinutes: z.number().int().nonnegative().nullable().optional(),
      })
      .refine((changes) => Object.keys(changes).length > 0),
  }),
  // `title` es el de la tarea al ocurrir el evento (TRD §5): la bitácora lo conserva tras purgarla.
  "task.assignees_changed": z.strictObject({
    title: z.string().min(1),
    added: z.array(uuid),
    removed: z.array(uuid),
  }),
  "task.tag_added": z.strictObject({
    title: z.string().min(1),
    tagId: uuid,
    name: z.string().min(1),
  }),
  "task.tag_removed": z.strictObject({
    title: z.string().min(1),
    tagId: uuid,
    name: z.string().min(1),
  }),
  "checklist.created": z.strictObject({
    title: z.string().min(1),
    checklistId: uuid,
    name: z.string().min(1),
  }),
  "checklist.renamed": z.strictObject({
    title: z.string().min(1),
    checklistId: uuid,
    name: z.string().min(1),
  }),
  "checklist.deleted": z.strictObject({ title: z.string().min(1), checklistId: uuid }),
  // Sin el texto del ítem (hasta 500 grafemas): junto al título podría pasar de los 64 KB del socket
  // (TRD §8); quien muestra la checklist la relee.
  "checklist.item_added": z.strictObject({
    title: z.string().min(1),
    checklistId: uuid,
    itemId: uuid,
  }),
  "checklist.item_updated": z.strictObject({
    title: z.string().min(1),
    checklistId: uuid,
    itemId: uuid,
    textChanged: z.literal(true).optional(),
    done: z.boolean().optional(),
  }),
  "checklist.item_deleted": z.strictObject({
    title: z.string().min(1),
    checklistId: uuid,
    itemId: uuid,
  }),
  // Una tarea (con sus subtareas) pasa a otro tablero, quizá de otro proyecto, con la misma clave.
  // `projectId` y `boardId` del evento son los de destino; los de origen van aquí para que su
  // tablero la quite en vivo.
  "task.transferred": z.strictObject({
    title: z.string().min(1),
    fromProjectId: uuid,
    fromBoardId: uuid,
    columnId: uuid,
    position: z.string().min(1),
    // Solo cuántas: la lista podría pasar del límite del socket (TRD §8); el cliente recarga las
    // subtareas por el padre.
    subtasks: z.number().int().nonnegative(),
  }),
  // Una tarea va a la papelera con sus subtareas (las que no lo estaban ya), o vuelve de ella con las
  // que se fueron con ella (PRD §8.3). Solo cuántas, por el límite del socket (TRD §8).
  "task.trashed": z.strictObject({
    title: z.string().min(1),
    subtasks: z.number().int().nonnegative(),
  }),
  "task.restored": z.strictObject({
    title: z.string().min(1),
    columnId: uuid,
    position: z.string().min(1),
    subtasks: z.number().int().nonnegative(),
  }),
  // Una tarea cambia de columna dentro de su tablero. F1-T06 lo emite al moverla; al borrar una
  // columna lo emite el sistema por cada tarea que pasa a la columna destino.
  "task.moved": z.strictObject({
    title: z.string().min(1),
    fromColumnId: uuid.nullable(),
    toColumnId: uuid,
    position: z.string().min(1),
  }),
  // Foco (F2). `completed` llega a cero o la detiene la cuenta; `abandoned`, descartada: no cuenta.
  "pomodoro.started": focusSession,
  "pomodoro.paused": focusSession,
  "pomodoro.resumed": focusSession,
  "pomodoro.completed": focusSession,
  "pomodoro.abandoned": focusSession,
  /** Solo los campos que cambiaron, con su valor nuevo. */
  "pomodoro.settings_changed": z.strictObject({ changes: focusSettingsChange }),
} as const satisfies Record<string, z.ZodType>;

export type EventType = keyof typeof eventPayloads;
export type EventPayload<T extends EventType> = z.infer<(typeof eventPayloads)[T]>;

/** Tipos de ámbito de cuenta: los únicos que admiten `workspace_id` nulo (TRD §5). */
export function isAccountScoped(type: string): boolean {
  return type === "workspace.deleted" || type.startsWith("pomodoro.");
}
