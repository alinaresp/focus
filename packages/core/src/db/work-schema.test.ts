// Esquema de trabajo (F1-T01): tasks.subtask-single-level a nivel de base y la jerarquía que la base
// impide romper aunque un caso de uso se equivoque (carpeta, columna, tablero o tag de otro sitio).
// Sobre la migración real en PGlite y el mundo estándar; cada caso se deshace al terminar.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq, inArray, sql } from "drizzle-orm";
import { createTestDb, pgFailure, SQLSTATE, type PgFailure, type TestDb } from "../../test/db";
import { createWorld, type World } from "../../test/fixtures/world";
import { addBoard, addTask } from "../../test/work";
import { organization } from "./schema/auth";
import { boards, columns, folders, projects, tags, tasks, taskTags } from "./schema/work";

let db: TestDb;
let world: World;

beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(() => db.close());

/** Ejecuta `run` en una transacción que se deshace siempre (también tras sus restricciones
 * diferidas, que se comprueban antes con `SET CONSTRAINTS ALL IMMEDIATE`) y devuelve el error de
 * Postgres que lanzó, o `undefined`. */
async function failureOf(run: (tx: TestDb) => Promise<unknown>): Promise<PgFailure | undefined> {
  const rollback = new Error("rollback");
  return pgFailure(() =>
    db
      .transaction(async (tx) => {
        await run(tx as unknown as TestDb);
        await tx.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
        throw rollback;
      })
      .catch((error: unknown) => {
        if (error !== rollback) throw error;
      }),
  );
}

const SINGLE_LEVEL = { code: SQLSTATE.checkViolation, constraint: "tasks_single_level" };
const SAME_BOARD = { code: SQLSTATE.foreignKeyViolation, constraint: "tasks_parent_same_board_fk" };

const setParent = (tx: TestDb, taskId: string, parentId: string | null) =>
  tx.update(tasks).set({ parentId }).where(eq(tasks.id, taskId));

describe("tasks.subtask-single-level (base)", () => {
  test("una subtarea de una subtarea se rechaza", async () => {
    const { boceto, texto } = world.work.tasks;
    expect(await failureOf((tx) => setParent(tx, texto.id, boceto.id))).toEqual(SINGLE_LEVEL);
  });

  test("crear una subtarea de una subtarea se rechaza", async () => {
    const { tablero } = world.work.boards;
    expect(
      await failureOf((tx) =>
        addTask(tx, {
          workspaceId: world.workspaces.foc,
          boardId: tablero.boardId,
          columnId: tablero.columns.not_started,
          parentId: world.work.tasks.boceto.id,
        }),
      ),
    ).toEqual(SINGLE_LEVEL);
  });

  test("una tarea con subtareas no puede pasar a tener padre", async () => {
    const { portada, texto } = world.work.tasks;
    expect(await failureOf((tx) => setParent(tx, portada.id, texto.id))).toEqual(SINGLE_LEVEL);
  });

  test("el id de una tarea no cambia", async () => {
    const { texto } = world.work.tasks;
    expect(
      await failureOf((tx) =>
        tx
          .update(tasks)
          .set({ id: "0190a000-0000-7000-8000-0000000000fe" })
          .where(eq(tasks.id, texto.id)),
      ),
    ).toEqual({ code: SQLSTATE.checkViolation, constraint: "tasks_id_immutable" });
  });

  test("una tarea no es su propio padre", async () => {
    const { texto } = world.work.tasks;
    expect(await failureOf((tx) => setParent(tx, texto.id, texto.id))).toEqual({
      code: SQLSTATE.checkViolation,
      constraint: "tasks_not_own_parent",
    });
  });

  test("un padre que no existe se rechaza", async () => {
    const { texto } = world.work.tasks;
    const ghost = "0190a000-0000-7000-8000-0000000000ff";
    expect(await failureOf((tx) => setParent(tx, texto.id, ghost))).toEqual(SAME_BOARD);
  });

  test("el padre está en el mismo tablero: otro tablero u otro workspace se rechazan", async () => {
    const { texto, anuncio, factura } = world.work.tasks;
    expect(await failureOf((tx) => setParent(tx, anuncio.id, texto.id))).toEqual(SAME_BOARD);
    expect(await failureOf((tx) => setParent(tx, factura.id, texto.id))).toEqual(SAME_BOARD);
  });

  test("hacer subtarea a una tarea suelta del mismo tablero, sí", async () => {
    const { texto, portada } = world.work.tasks;
    expect(await failureOf((tx) => setParent(tx, texto.id, portada.id))).toBeUndefined();
  });

  test("transferir el padre con sus subtareas en una transacción vale; solo el padre, no", async () => {
    const { portada, boceto } = world.work.tasks;
    const { campana } = world.work.boards;
    const moveTo = (tx: TestDb, ids: string[]) =>
      tx
        .update(tasks)
        .set({ boardId: campana.boardId, columnId: campana.columns.not_started })
        .where(inArray(tasks.id, ids));
    expect(
      await failureOf(async (tx) => {
        await moveTo(tx, [portada.id]);
        await moveTo(tx, [boceto.id]);
      }),
    ).toBeUndefined();
    expect(await failureOf((tx) => moveTo(tx, [portada.id]))).toEqual(SAME_BOARD);
  });
});

describe("jerarquía coherente", () => {
  test("una tarea no usa una columna de otro tablero", async () => {
    const { texto } = world.work.tasks;
    const { campana } = world.work.boards;
    expect(
      await failureOf((tx) =>
        tx.update(tasks).set({ columnId: campana.columns.active }).where(eq(tasks.id, texto.id)),
      ),
    ).toEqual({ code: SQLSTATE.foreignKeyViolation, constraint: "tasks_column_board_fk" });
  });

  test("una tarea no está en un tablero de otro workspace", async () => {
    const { texto } = world.work.tasks;
    const { ajeno } = world.work.boards;
    expect(
      await failureOf((tx) =>
        tx
          .update(tasks)
          .set({ boardId: ajeno.boardId, columnId: ajeno.columns.not_started })
          .where(eq(tasks.id, texto.id)),
      ),
    ).toEqual({ code: SQLSTATE.foreignKeyViolation, constraint: "tasks_board_workspace_fk" });
  });

  test("un tablero no va en una carpeta de otro proyecto", async () => {
    const { interno } = world.work.boards;
    expect(
      await failureOf((tx) =>
        tx
          .update(boards)
          .set({ folderId: world.work.folders.lanzamiento })
          .where(eq(boards.id, interno.boardId)),
      ),
    ).toEqual({ code: SQLSTATE.foreignKeyViolation, constraint: "boards_folder_project_fk" });
  });

  test("un tablero no cuelga de un proyecto de otro workspace", async () => {
    expect(
      await failureOf((tx) =>
        addBoard(tx, { workspaceId: world.workspaces.foc, projectId: world.spare.otrProject }),
      ),
    ).toEqual({ code: SQLSTATE.foreignKeyViolation, constraint: "boards_project_workspace_fk" });
  });

  test("un tag de otro workspace no se pone en una tarea", async () => {
    expect(
      await failureOf(async (tx) => {
        const [tag] = await tx
          .insert(tags)
          .values({ workspaceId: world.workspaces.otr, name: "ajeno" })
          .returning({ id: tags.id });
        await tx.insert(taskTags).values({
          taskId: world.work.tasks.texto.id,
          tagId: tag!.id,
          workspaceId: world.workspaces.foc,
        });
      }),
    ).toEqual({ code: SQLSTATE.foreignKeyViolation, constraint: "task_tags_tag_fk" });
  });
});

describe("valores de tareas, columnas y tags", () => {
  test("el número es único por workspace, no entre workspaces", async () => {
    const { portada, factura } = world.work.tasks;
    expect(portada.number).toBe(1);
    expect(factura.number).toBe(1);
    expect(
      await failureOf((tx) =>
        tx
          .update(tasks)
          .set({ number: portada.number })
          .where(eq(tasks.id, world.work.tasks.texto.id)),
      ),
    ).toEqual({ code: SQLSTATE.uniqueViolation, constraint: "tasks_workspace_number_unique" });
  });

  test("el contador del workspace sigue al último número", async () => {
    const [foc] = await db
      .select({ next: organization.nextTaskNumber })
      .from(organization)
      .where(eq(organization.id, world.workspaces.foc));
    expect(foc?.next).toBe(world.work.tasks.nomina.number + 1);
  });

  test.each([
    ["una hora de inicio sin día", { startTime: "09:00" }, "tasks_start_time_needs_date"],
    ["una hora de vencimiento sin día", { dueTime: "18:30" }, "tasks_due_time_needs_date"],
    ["una prioridad fuera de la lista", { priority: "critical" }, "tasks_priority_valid"],
    ["una estimación negativa", { estimateMinutes: -5 }, "tasks_estimate_non_negative"],
  ] as const)("%s se rechaza", async (_case, values, constraint) => {
    expect(
      await failureOf((tx) =>
        tx.update(tasks).set(values).where(eq(tasks.id, world.work.tasks.texto.id)),
      ),
    ).toEqual({ code: SQLSTATE.checkViolation, constraint });
  });

  test("fechas con hora opcional y sin zona se guardan tal cual", async () => {
    const values = { startDate: "2027-01-04", dueDate: "2027-01-08", dueTime: "18:30:00" };
    expect(
      await failureOf(async (tx) => {
        await tx.update(tasks).set(values).where(eq(tasks.id, world.work.tasks.texto.id));
        const [row] = await tx
          .select({ startDate: tasks.startDate, dueDate: tasks.dueDate, dueTime: tasks.dueTime })
          .from(tasks)
          .where(eq(tasks.id, world.work.tasks.texto.id));
        expect(row).toEqual({ ...values });
      }),
    ).toBeUndefined();
  });

  test("una categoría de columna fuera de la lista se rechaza", async () => {
    expect(
      await failureOf((tx) =>
        tx
          .update(columns)
          .set({ category: "blocked" })
          .where(eq(columns.id, world.work.boards.tablero.columns.active)),
      ),
    ).toEqual({ code: SQLSTATE.checkViolation, constraint: "columns_category_valid" });
  });

  test.each(["Con Mayúsculas", "con espacio", "-guion", "acento-é", ""])(
    "slug de proyecto no válido: %p",
    async (slug) => {
      expect(
        await failureOf((tx) =>
          tx.update(projects).set({ slug }).where(eq(projects.id, world.resources.project)),
        ),
      ).toEqual({ code: SQLSTATE.checkViolation, constraint: "projects_slug_format" });
    },
  );

  test("«Urgente» y «urgente» son el mismo tag en un workspace, no en dos", async () => {
    expect(
      await failureOf((tx) =>
        tx.insert(tags).values([
          { workspaceId: world.workspaces.foc, name: "Urgente" },
          { workspaceId: world.workspaces.foc, name: "urgente" },
        ]),
      ),
    ).toEqual({ code: SQLSTATE.uniqueViolation, constraint: "tags_workspace_name_unique" });
    expect(
      await failureOf((tx) =>
        tx.insert(tags).values([
          { workspaceId: world.workspaces.foc, name: "Urgente" },
          { workspaceId: world.workspaces.otr, name: "urgente" },
        ]),
      ),
    ).toBeUndefined();
  });
});

describe("posiciones", () => {
  test("se ordenan byte a byte, como las claves de fractional-indexing", async () => {
    const result = await db.execute<{ table_name: string; collation_name: string | null }>(sql`
      SELECT table_name, collation_name FROM information_schema.columns
      WHERE table_schema = 'public' AND column_name = 'position' ORDER BY table_name`);
    expect(result.rows).toEqual(
      ["boards", "checklist_items", "checklists", "columns", "folders", "tasks"].map((t) => ({
        table_name: t,
        collation_name: "C",
      })),
    );
    expect(
      await failureOf(async (tx) => {
        const { tablero } = world.work.boards;
        for (const position of ["a1", "Zz", "aV", "a0"]) {
          await addTask(tx, {
            workspaceId: world.workspaces.foc,
            boardId: tablero.boardId,
            columnId: tablero.columns.done,
            position,
          });
        }
        const rows = await tx
          .select({ position: tasks.position })
          .from(tasks)
          .where(eq(tasks.columnId, tablero.columns.done))
          .orderBy(tasks.position);
        expect(rows.map((row) => row.position)).toEqual(["Zz", "a0", "a1", "aV"]);
      }),
    ).toBeUndefined();
  });
});

describe("borrado", () => {
  test("una carpeta con tableros no se borra", async () => {
    expect(
      await failureOf((tx) =>
        tx.delete(folders).where(eq(folders.id, world.work.folders.lanzamiento)),
      ),
    ).toEqual({ code: SQLSTATE.foreignKeyViolation, constraint: "boards_folder_project_fk" });
  });

  test("una columna con tareas vivas no se borra", async () => {
    const { tablero } = world.work.boards;
    expect(
      await failureOf((tx) => tx.delete(columns).where(eq(columns.id, tablero.columns.active))),
    ).toEqual({ code: SQLSTATE.checkViolation, constraint: "tasks_column_unless_trashed" });
  });

  test("una columna con solo tareas en la papelera se borra y ellas quedan sin columna", async () => {
    const { tablero } = world.work.boards;
    const { texto } = world.work.tasks;
    expect(
      await failureOf(async (tx) => {
        await tx
          .update(tasks)
          .set({ deletedAt: sql`now()` as unknown as string })
          .where(eq(tasks.id, texto.id));
        await tx.delete(columns).where(eq(columns.id, tablero.columns.active));
        const [row] = await tx
          .select({ boardId: tasks.boardId, columnId: tasks.columnId })
          .from(tasks)
          .where(eq(tasks.id, texto.id));
        expect(row).toEqual({ boardId: tablero.boardId, columnId: null });
      }),
    ).toBeUndefined();
  });

  test("solo una tarea en la papelera puede no tener columna", async () => {
    expect(
      await failureOf((tx) =>
        tx.update(tasks).set({ columnId: null }).where(eq(tasks.id, world.work.tasks.texto.id)),
      ),
    ).toEqual({ code: SQLSTATE.checkViolation, constraint: "tasks_column_unless_trashed" });
  });

  test("un tablero con tareas no se borra, tampoco si solo quedan en la papelera", async () => {
    const { campana } = world.work.boards;
    expect(
      await failureOf(async (tx) => {
        await tx
          .update(tasks)
          .set({ deletedAt: sql`now()` as unknown as string })
          .where(eq(tasks.boardId, campana.boardId));
        await tx.delete(boards).where(eq(boards.id, campana.boardId));
      }),
    ).toEqual({ code: SQLSTATE.foreignKeyViolation, constraint: "tasks_board_workspace_fk" });
  });

  test("borrar el workspace se lleva su trabajo y deja el del otro", async () => {
    expect(
      await failureOf(async (tx) => {
        await tx.delete(organization).where(eq(organization.id, world.workspaces.foc));
        const count = async (table: typeof projects | typeof tasks, workspaceId: string) =>
          (await tx.select().from(table).where(eq(table.workspaceId, workspaceId))).length;
        expect(await count(projects, world.workspaces.foc)).toBe(0);
        expect(await count(tasks, world.workspaces.foc)).toBe(0);
        expect(
          await tx.select().from(boards).where(eq(boards.workspaceId, world.workspaces.foc)),
        ).toEqual([]);
        expect(await count(projects, world.workspaces.otr)).toBe(1);
        expect(await count(tasks, world.workspaces.otr)).toBe(1);
      }),
    ).toBeUndefined();
  });
});

describe("grant_targets", () => {
  test("lista los proyectos y las tareas reales con su workspace", async () => {
    const result = await db.execute<{
      resource_type: string;
      resource_id: string;
      workspace_id: string;
    }>(sql`SELECT resource_type, resource_id, workspace_id FROM grant_targets`);
    const { foc, otr } = world.workspaces;
    const { portada, texto, boceto, anuncio, nomina, factura } = world.work.tasks;
    const expected = (
      [
        ["project", world.resources.project, foc],
        ["project", world.spare.focProject, foc],
        ["project", world.spare.otrProject, otr],
        ...[portada, texto, boceto, anuncio, nomina].map((t) => ["task", t.id, foc]),
        ["task", factura.id, otr],
      ] as [string, string, string][]
    ).map(([resource_type, resource_id, workspace_id]) => ({
      resource_type,
      resource_id,
      workspace_id,
    }));
    const sort = (rows: { resource_id: string }[]) =>
      [...rows].sort((a, b) => a.resource_id.localeCompare(b.resource_id));
    expect(sort(result.rows)).toEqual(sort(expected));
    expect(
      await db
        .select({ id: tasks.id })
        .from(tasks)
        .where(and(eq(tasks.workspaceId, foc), eq(tasks.id, world.resources.task))),
    ).toHaveLength(1);
  });
});
