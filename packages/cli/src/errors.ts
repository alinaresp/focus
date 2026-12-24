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

interface PublicData {
  code?: unknown;
  reason?: unknown;
  retryAfterSeconds?: unknown;
}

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
      return new CliError(
        EXIT.unauthenticated,
        `El token no vale: está revocado, caducado o mal copiado. Crea uno nuevo en ${context.url}/ajustes/tokens`,
        "token_invalid",
      );
    case "FORBIDDEN":
      return reason === "scope_missing" && context.scope !== undefined
        ? new CliError(EXIT.forbidden, `Tu token no tiene el scope ${context.scope}.`, reason)
        : new CliError(EXIT.forbidden, "No tienes permiso para hacer esto.", reason ?? "forbidden");
    case "NOT_FOUND":
      return new CliError(
        EXIT.notFound,
        context.missing ?? "No existe o no tienes acceso.",
        "not_found",
      );
    case "BAD_REQUEST":
      return new CliError(EXIT.usage, "Los datos no son válidos.", reason ?? "invalid");
    case "TOO_MANY_REQUESTS": {
      const wait =
        typeof data.retryAfterSeconds === "number" ? ` Espera ${data.retryAfterSeconds} s.` : "";
      return new CliError(EXIT.unexpected, `Demasiadas peticiones.${wait}`, "rate_limited");
    }
    case "CONFLICT":
      return new CliError(
        EXIT.unexpected,
        "No se ha podido guardar: algo ha cambiado. Inténtalo otra vez.",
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
  const of = cited === undefined ? "" : ` «${cited}»`;
  const message = {
    "commander.help": "Falta el comando.",
    "commander.unknownCommand": `No existe el comando${of}.`,
    "commander.unknownOption": `No existe la opción${of}.`,
    "commander.missingArgument": `Falta el argumento${of}.`,
    "commander.optionMissingArgument": `Falta el valor de la opción${of}.`,
    "commander.missingMandatoryOptionValue": `Falta la opción${of}.`,
    "commander.excessArguments": "Sobran argumentos.",
    "commander.invalidArgument": `El valor${of} no vale.`,
  }[error.code];
  return new CliError(
    EXIT.usage,
    `${message ?? "El comando no está bien escrito."} Usa --help para ver cómo se escribe.`,
    "usage",
  );
}
