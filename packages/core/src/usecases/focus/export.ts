// Exportar a CSV las sesiones de foco completadas de la cuenta (PRD §10), una por fila y con los
// mismos filtros y permisos que las estadísticas. Horas en la zona de la cuenta.
import { asc, eq, sql } from "drizzle-orm";
import { organization } from "../../db/schema/auth";
import { pomodoroSessions } from "../../db/schema/focus";
import { tasks } from "../../db/schema/work";
import { Invalid } from "../../errors";
import { csvRow, textCell } from "../../focus/csv";
import { closedMs, focusHistory, type HistoryInput, readableTasks } from "../../focus/history";
import { readUseCase } from "../define";

/** Más de cien sesiones al día durante un año: no es un uso real. */
const MAX_ROWS = 40_000;
const HEADER = ["fecha", "inicio", "minutos", "segundos", "workspace", "tarea", "título"];
const HIDDEN = "Tarea sin acceso";

export const exportFocus = readUseCase(
  "focus.export",
  async (tx, input: HistoryInput): Promise<{ filename: string; csv: string }> => {
    const history = await focusHistory(tx, input);
    const { from, to, timeZone, userId } = history;
    const rows = await tx
      .select({
        startedAt: pomodoroSessions.startedAt,
        ms: closedMs,
        taskId: pomodoroSessions.taskId,
        workspace: organization.name,
        key: sql<string>`${organization.key} || '-' || ${tasks.number}`,
        title: tasks.title,
      })
      .from(pomodoroSessions)
      .leftJoin(tasks, eq(tasks.id, pomodoroSessions.taskId))
      .leftJoin(organization, eq(organization.id, tasks.workspaceId))
      .where(history.where)
      .orderBy(asc(pomodoroSessions.startedAt), asc(pomodoroSessions.id))
      .limit(MAX_ROWS + 1);
    if (rows.length > MAX_ROWS) throw new Invalid("range_too_long", ["from", "to"]);
    const ids = new Set(rows.flatMap((row) => (row.taskId === null ? [] : [row.taskId])));
    const readable = await readableTasks(tx, input.actor, userId, [...ids]);

    let csv = csvRow(HEADER);
    for (const row of rows) {
      const start = Temporal.Instant.from(row.startedAt).toZonedDateTimeISO(timeZone);
      const visible = row.taskId !== null && readable.has(row.taskId);
      const [workspace, key, title] = visible
        ? [row.workspace ?? "", row.key ?? "", row.title ?? ""]
        : ["", "", row.taskId === null ? "" : HIDDEN];
      csv += csvRow([
        start.toPlainDate().toString(),
        start.toPlainTime().toString({ smallestUnit: "minute" }),
        (row.ms / 60_000).toFixed(2),
        // Exactos: sumados dan lo mismo que las estadísticas; los minutos van redondeados.
        (row.ms / 1000).toFixed(3),
        textCell(workspace),
        textCell(key),
        textCell(title),
      ]);
    }
    return { filename: `foco-${from.toString()}-${to.toString()}.csv`, csv };
  },
);
