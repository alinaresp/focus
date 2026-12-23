// Proyectos y tareas de ejemplo de la semilla (F1-T25): enseñan lo que hay en un tablero, en la lista y
// en Mis tareas. Con los casos de uso, como si los creara la cuenta demo: con su actividad y sus
// permisos.
import type { Actor } from "../auth/can";
import { createBoard } from "../usecases/boards/create";
import { addChecklistItem } from "../usecases/checklists/add-item";
import { createChecklist } from "../usecases/checklists/create";
import { updateChecklistItem } from "../usecases/checklists/update-item";
import { createFolder } from "../usecases/folders/create";
import { createProject } from "../usecases/projects/create";
import { createTag } from "../usecases/tags/create";
import { addTag } from "../usecases/tasks/add-tag";
import { createTask } from "../usecases/tasks/create";
import { setAssignees } from "../usecases/tasks/set-assignees";
import type { ColumnCategory, TaskPriority } from "../work/values";
import type { Db } from "./client";
import { and, eq, sql } from "drizzle-orm";
import { columns, tags } from "./schema/work";

interface Sample {
  title: string;
  /** Por defecto, sin empezar. */
  in?: ColumnCategory;
  priority?: TaskPriority;
  /** Días desde hoy; negativo, ya vencida. */
  due?: number;
  dueTime?: string;
  estimateMinutes?: number;
  description?: string;
  tags?: readonly string[];
  mine?: boolean;
  subtasks?: readonly string[];
  /** Elementos con `x` delante, ya hechos. */
  checklist?: { name: string; items: readonly string[] };
}

const SPRINT: readonly Sample[] = [
  {
    title: "Escribir el texto de la portada",
    in: "active",
    priority: "high",
    due: 0,
    dueTime: "18:00",
    estimateMinutes: 90,
    tags: ["contenido"],
    mine: true,
    description:
      "Una frase que diga **qué hace** la app y otra que diga **para quién** es.\n\n- Sin tecnicismos\n- Que quepa en un móvil",
    checklist: {
      name: "Antes de darlo por bueno",
      items: ["x Leerlo en voz alta", "Pedir una segunda opinión"],
    },
  },
  {
    title: "Corregir el formulario de contacto",
    priority: "urgent",
    due: -2,
    tags: ["error"],
    mine: true,
    description: "Al enviarlo sin teléfono no dice qué falta.",
  },
  {
    title: "Preparar las capturas para la guía",
    priority: "medium",
    due: 1,
    tags: ["contenido", "diseño"],
    mine: true,
    subtasks: ["Capturas del tablero", "Capturas en el móvil"],
  },
  { title: "Elegir el proveedor de correo", priority: "low", mine: true, estimateMinutes: 45 },
  { title: "Revisar los textos legales", due: 20, tags: ["contenido"], mine: true },
  {
    title: "Medir la velocidad en un móvil antiguo",
    in: "active",
    priority: "medium",
    tags: ["diseño"],
  },
  { title: "Comprar el dominio", in: "done", mine: true },
  { title: "Definir la paleta de colores", in: "done", tags: ["diseño"] },
  {
    title: "Hacer una versión para reloj",
    in: "closed",
    description: "Descartada por ahora: casi nadie la ha pedido.",
  },
];

const HOME: readonly Sample[] = [
  {
    title: "Pedir presupuesto a dos pintores",
    priority: "medium",
    due: 10,
    mine: true,
  },
  { title: "Medir las ventanas del salón", in: "active", tags: ["casa"] },
  {
    title: "Comprar material",
    tags: ["casa"],
    checklist: {
      name: "Lista",
      items: ["Rodillos", "Cinta de carrocero", "x Plástico para el suelo"],
    },
  },
];

const IDEAS: readonly Sample[] = [
  { title: "Artículo: cómo organizar la semana en diez minutos" },
  { title: "Vídeo corto enseñando el tablero", priority: "low" },
];

/** Crea los ejemplos en un workspace vacío. `today` es el día de la cuenta demo. */
export async function seedWork(
  db: Db,
  {
    actor,
    userId,
    workspaceId,
    today,
  }: { actor: Actor; userId: string; workspaceId: string; today: Temporal.PlainDate },
): Promise<{ projects: number; tasks: number }> {
  const tagIds = new Map<string, string>();
  for (const name of ["contenido", "diseño", "error", "casa"]) {
    // Un workspace sin proyectos puede tener ya sus tags.
    const [own] = await db
      .select({ id: tags.id })
      .from(tags)
      .where(and(eq(tags.workspaceId, workspaceId), eq(sql`lower(${tags.name})`, name)));
    tagIds.set(name, own?.id ?? (await createTag(db, { actor, workspaceId, name })).tagId);
  }
  let tasks = 0;

  async function fill(boardId: string, samples: readonly Sample[]) {
    for (const sample of samples) {
      const [column] = await db
        .select({ id: columns.id })
        .from(columns)
        .where(and(eq(columns.boardId, boardId), eq(columns.category, sample.in ?? "not_started")));
      const { taskId } = await createTask(db, {
        actor,
        boardId,
        columnId: column!.id,
        title: sample.title,
        ...(sample.description === undefined ? {} : { descriptionMd: sample.description }),
        ...(sample.priority === undefined ? {} : { priority: sample.priority }),
        ...(sample.due === undefined
          ? {}
          : { dueDate: today.add({ days: sample.due }).toString() }),
        ...(sample.dueTime === undefined ? {} : { dueTime: sample.dueTime }),
        ...(sample.estimateMinutes === undefined
          ? {}
          : { estimateMinutes: sample.estimateMinutes }),
      });
      tasks += 1;
      if (sample.mine === true) await setAssignees(db, { actor, taskId, userIds: [userId] });
      for (const name of sample.tags ?? []) {
        await addTag(db, { actor, taskId, tagId: tagIds.get(name)! });
      }
      for (const title of sample.subtasks ?? []) {
        await createTask(db, { actor, boardId, parentId: taskId, title });
        tasks += 1;
      }
      if (sample.checklist === undefined) continue;
      const { checklistId } = await createChecklist(db, {
        actor,
        taskId,
        name: sample.checklist.name,
      });
      for (const item of sample.checklist.items) {
        const done = item.startsWith("x ");
        const { itemId } = await addChecklistItem(db, {
          actor,
          taskId,
          checklistId,
          text: done ? item.slice(2) : item,
        });
        if (done) await updateChecklistItem(db, { actor, taskId, itemId, done });
      }
    }
  }

  const launch = await createProject(db, { actor, workspaceId, name: "Lanzamiento de la web" });
  const sprint = await createBoard(db, { actor, projectId: launch.projectId, name: "Sprint 1" });
  await fill(sprint.boardId, SPRINT);
  const { folderId } = await createFolder(db, {
    actor,
    projectId: launch.projectId,
    name: "Difusión",
  });
  const ideas = await createBoard(db, {
    actor,
    projectId: launch.projectId,
    folderId,
    name: "Ideas de contenido",
  });
  await fill(ideas.boardId, IDEAS);
  const home = await createProject(db, { actor, workspaceId, name: "Casa" });
  const works = await createBoard(db, { actor, projectId: home.projectId, name: "Reforma" });
  await fill(works.boardId, HOME);
  return { projects: 2, tasks };
}
