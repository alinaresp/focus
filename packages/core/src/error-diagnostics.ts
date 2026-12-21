// Diagnóstico de un error apto para el log (ESTANDARES §5). Los errores de base pueden llevar datos
// de usuario: Drizzle mete los parámetros en el mensaje y la traza de `DrizzleQueryError`, y
// Postgres los valores en `detail` ("Key (email)=(…)"). De ellos solo se guarda lo estructural.
// Se comprueba por forma, no con `instanceof`: puede haber más de una copia de drizzle-orm.

const SQLSTATE = /^[0-9A-Z]{5}$/;
const MAX_DEPTH = 5;

type Diagnostic = Record<string, unknown>;

function isQueryError(error: Error): error is Error & { query: string; params: unknown[] } {
  const candidate = error as { query?: unknown; params?: unknown };
  return typeof candidate.query === "string" && Array.isArray(candidate.params);
}

function isZodError(
  error: Error,
): error is Error & { issues: { path: PropertyKey[]; code: string }[] } {
  const issues = (error as { issues?: unknown }).issues;
  return error.name === "ZodError" && Array.isArray(issues);
}

function sqlState(error: Error): string | undefined {
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" && SQLSTATE.test(code) ? code : undefined;
}

/** tRPC envuelve el error original copiando su mensaje y su traza; la causa ya se describe aparte. */
function isWrapper(error: Error): boolean {
  return error.name === "TRPCError" && error.cause instanceof Error;
}

export interface DiagnosticOptions {
  /** Si es `false`, ningún mensaje ni traza: para errores provocados por la entrada del cliente. */
  messages?: boolean;
}

function describe(error: Error, options: DiagnosticOptions): Diagnostic {
  if (isWrapper(error)) return { name: error.name, code: (error as { code?: unknown }).code };
  // Un ZodError cita en su mensaje los valores rechazados: solo la ruta y el código de cada fallo.
  if (isZodError(error)) {
    return {
      name: error.name,
      issues: error.issues.slice(0, 20).map((issue) => ({
        path: issue.path.map((part) => (/^[A-Za-z0-9_]{1,64}$/.test(String(part)) ? part : "?")),
        code: issue.code,
      })),
    };
  }
  // El parser de JSON puede citar la entrada rechazada en su mensaje y su traza.
  if (error.name === "SyntaxError" || options.messages === false) return { name: error.name };
  if (isQueryError(error)) {
    // El SQL lleva marcadores ($1, $2…); los valores van en `params` y no se registran.
    return { name: error.name, query: error.query, params: error.params.length };
  }
  const state = sqlState(error);
  if (state !== undefined) {
    const pg = error as {
      constraint?: unknown;
      table?: unknown;
      column?: unknown;
      schema?: unknown;
    };
    const pick = (value: unknown) => (typeof value === "string" ? value : undefined);
    return {
      name: error.name,
      sqlstate: state,
      constraint: pick(pg.constraint),
      table: pick(pg.table),
      column: pick(pg.column),
      schema: pick(pg.schema),
    };
  }
  return { name: error.name, message: error.message, stack: error.stack };
}

/** La cadena de causas del error, cada una reducida a lo que se puede registrar. */
export function errorDiagnostics(error: unknown, options: DiagnosticOptions = {}): Diagnostic[] {
  const chain: Diagnostic[] = [];
  let current: unknown = error;
  while (current instanceof Error && chain.length < MAX_DEPTH) {
    chain.push(describe(current, options));
    current = current.cause;
  }
  if (chain.length === 0) chain.push({ name: typeof error, value: "(no es un Error)" });
  return chain;
}
