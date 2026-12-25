// Códigos de salida del CLI (TRD §10) y qué mensaje y código le toca a cada error.
import { TRPCClientError } from "@trpc/client";
import type { CommanderError } from "commander";

export const EXIT = {
  ok: 0,
  unexpected: 1,
  usage: 2,
  unauthenticated: 3,
  forbidden: 4,
  notFound: 5,
} as const;
export type ExitCode = (typeof EXIT)[keyof typeof EXIT];

/** Un error que ya sabe qué decir y con qué código salir. */
export class CliError extends Error {
  constructor(
    readonly exitCode: ExitCode,
    message: string,
    readonly reason: string,
  ) {
    super(message);
  }
}

const FIELDS: Record<string, string> = {
  title: "el título (de 1 a 200 caracteres)",
  descriptionMd: "la descripción (hasta 20 000 caracteres)",
  priority: "la prioridad",
  startDate: "la fecha de inicio",
  startTime: "la hora de inicio",
  dueDate: "la fecha de vencimiento",
  dueTime: "la hora de vencimiento",
  estimateMinutes: "la estimación (minutos, de 0 a 60 000)",
};

/** Lo que impide un cambio, por el código que da la API. */
const REASONS: Record<string, string> = {
  project_archived: "El proyecto está archivado: solo se puede leer.",
  task_trashed: "La tarea está en la papelera: restáurala antes.",
  parent_trashed: "Su tarea padre está en la papelera: restaura esa y volverá con ella.",
  column_required: "Ese tablero no tiene una columna equivalente: elige una con --column.",
  same_board: "La tarea ya está en ese tablero.",
  subtask_follows_parent: "Una subtarea va con su padre: transfiere la tarea padre.",
  parent_is_subtask: "Una subtarea no puede tener subtareas.",
  start_time_needs_date: "Una hora de inicio necesita su fecha.",
  due_time_needs_date: "Una hora de vencimiento necesita su fecha.",
  start_after_due: "La tarea empezaría después de vencer.",
  name_invalid: "El nombre no vale: está vacío, es demasiado largo o lleva caracteres de control.",
  tag_exists: "Ya hay un tag con ese nombre.",
  focus_active: "Ya hay una sesión en marcha: mírala con «foco pomodoro status».",
  focus_finished: "La sesión ya había llegado a su fin: está completada.",
  focus_changed: "Esa sesión ya había terminado y hay otra en marcha.",
  no_focus_session: "No hay ninguna sesión en marcha.",
  date_invalid: "Las fechas se escriben 2027-01-31.",
  range_invalid: "El primer día va antes que el último.",
  range_too_long: "Como mucho, un año.",
  too_many_checklists: "La tarea ya tiene todas las checklists que caben.",
  too_many_items: "La checklist ya tiene todos los ítems que caben.",
  no_changes: "No hay nada que cambiar.",
  checklist_grew:
    "La checklist tiene ítems nuevos desde que la leíste. No se ha borrado: vuelve a intentarlo.",
};

function explained(data: PublicData): string | undefined {
  if (typeof data.reason !== "string") return undefined;
  if (data.reason === "task_invalid" && Array.isArray(data.fields)) {
    const named = [...new Set(data.fields.map((field) => FIELDS[String(field)] ?? "un dato"))];
    return `No vale ${named.join(" ni ")}.`;
  }
  return REASONS[data.reason];
}

interface PublicData {
  code?: unknown;
  reason?: unknown;
  fields?: unknown;
  retryAfterSeconds?: unknown;
}

/** Un «no se puede» que el CLI ya sabe sin intentarlo, dicho igual que si lo dijera la API. */
export function fromReason(reason: string, scope?: string): CliError {
  const known = REASONS[reason];
  if (known !== undefined) return new CliError(EXIT.unexpected, known, reason);
  return new CliError(
    EXIT.forbidden,
    reason === "scope_missing" && scope !== undefined
      ? `Tu token no tiene el scope ${scope}.`
      : "No tienes permiso para hacer esto.",
    reason,
  );
}

export const tokenInvalid = (url: string): CliError =>
  new CliError(
    EXIT.unauthenticated,
    `El token no vale: está revocado, caducado o mal copiado. Crea uno nuevo en ${url}/ajustes/tokens`,
    "token_invalid",
  );

/** Lo que puede arreglarse solo: sin red, un servidor que reinicia o demasiadas peticiones. */
export const passing = (error: unknown): error is CliError =>
  error instanceof CliError &&
  ["unreachable", "server", "not_foco", "rate_limited"].includes(error.reason);

/** Un error de la API. `scope` es el que pedía el comando y `missing`, qué decir si algo no existe. */
export function fromApi(
  error: unknown,
  context: {
    url: string;
    /** Llegó una respuesta, aunque no se entendiera. */
    answered?: boolean;
    scope?: string | undefined;
    missing?: string | undefined;
  },
): CliError {
  if (error instanceof CliError) return error;
  const data: PublicData =
    error instanceof TRPCClientError && typeof error.data === "object" && error.data !== null
      ? (error.data as PublicData)
      : {};
  const reason = typeof data.reason === "string" ? data.reason : undefined;
  switch (data.code) {
    case "UNAUTHORIZED":
      return tokenInvalid(context.url);
    case "FORBIDDEN":
      return fromReason(reason ?? "forbidden", context.scope);
    case "NOT_FOUND":
      return new CliError(
        EXIT.notFound,
        context.missing ?? "No existe o no tienes acceso.",
        "not_found",
      );
    case "BAD_REQUEST":
      return new CliError(
        EXIT.usage,
        explained(data) ?? "Los datos no son válidos.",
        reason ?? "invalid",
      );
    case "TOO_MANY_REQUESTS": {
      const wait =
        typeof data.retryAfterSeconds === "number" ? ` Espera ${data.retryAfterSeconds} s.` : "";
      return new CliError(EXIT.unexpected, `Demasiadas peticiones.${wait}`, "rate_limited");
    }
    case "CONFLICT":
      return new CliError(
        EXIT.unexpected,
        explained(data) ?? "No se ha podido guardar: algo ha cambiado. Inténtalo otra vez.",
        reason ?? "conflict",
      );
    case undefined:
      return context.answered === true
        ? new CliError(
            EXIT.unexpected,
            `Lo que responde ${context.url} no se entiende: o no es Foco, o está fallando.`,
            "not_foco",
          )
        : new CliError(
            EXIT.unexpected,
            `No se ha podido conectar con ${context.url}.`,
            "unreachable",
          );
    default:
      return new CliError(EXIT.unexpected, "Algo ha fallado en el servidor.", "server");
  }
}

/** Los errores de uso de commander, en español; citan lo que se escribió, como hace él. */
export function fromCommander(error: CommanderError): CliError {
  const cited = /'([^']*)'/.exec(error.message)?.[1];
  const choices = /Allowed choices are ([^.]*)\./.exec(error.message)?.[1];
  const of = cited === undefined ? "" : ` «${cited}»`;
  const message = {
    "commander.help": "Falta el comando.",
    "commander.unknownCommand": `No existe el comando${of}.`,
    "commander.unknownOption": `No existe la opción${of}.`,
    "commander.missingArgument": `Falta el argumento${of}.`,
    "commander.optionMissingArgument": `Falta el valor de la opción${of}.`,
    "commander.missingMandatoryOptionValue": `Falta la opción${of}.`,
    "commander.excessArguments": "Sobran argumentos.",
    "commander.conflictingOption": "Esas opciones no van juntas.",
    "commander.invalidArgument": `No vale el valor de${of}.${choices === undefined ? "" : ` Puede ser: ${choices}.`}`,
  }[error.code];
  return new CliError(
    EXIT.usage,
    `${message ?? "El comando no está bien escrito."} Usa --help para ver cómo se escribe.`,
    "usage",
  );
}
