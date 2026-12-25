// Lo que decide `scripts/e2e.ts` antes de lanzar nada: con qué entorno, cómo se construye y cuántas
// pasadas. Aparte para poder probarlo sin navegador ni base de datos.

const PASSTHROUGH = ["PATH", "HOME", "CI", "TERM", "LANG", "PLAYWRIGHT_BROWSERS_PATH", "DEBUG"];

/** El entorno mínimo de los procesos hijos: servidores y tests fijan sus propias variables. */
export function childEnv(source: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(
    PASSTHROUGH.flatMap((name) => {
      const value = source[name];
      return value === undefined ? [] : [[name, value]];
    }),
  );
}

/** Bun, sin cargar el `.env` del clon. */
export const BUN = ["bun", "--no-env-file"] as const;
export const BUILD = [...BUN, "run", "build"] as const;

export interface Plan {
  /** Cada pasada, con una base y unos servidores nuevos: la web cuenta en memoria los intentos de
   * entrar y los emails de cada dirección, y repetir sobre los mismos agotaría sus cupos. */
  passes: number;
  /** Lo demás, para `playwright test`. */
  args: string[];
}

/** El valor de una opción en `args[at]`, pegado con `=` o en el argumento siguiente. */
function valueAt(args: readonly string[], at: number, names: readonly string[]) {
  const arg = args[at]!;
  if (names.includes(arg)) return { value: args[at + 1] ?? "", length: 2 };
  const name = names.find((one) => one.startsWith("--") && arg.startsWith(`${one}=`));
  return name === undefined ? null : { value: arg.slice(name.length + 1), length: 1 };
}

export function planOf(argv: readonly string[]): Plan {
  const plan: Plan = { passes: 1, args: [] };
  for (let i = 0; i < argv.length;) {
    const repeat = valueAt(argv, i, ["--repeat-each"]);
    const workers = valueAt(argv, i, ["--workers", "-j"]);
    if (repeat !== null) {
      const passes = /^\d{1,3}$/.test(repeat.value) ? Number(repeat.value) : 0;
      if (passes < 1) throw new Error(`--repeat-each pide un número, no «${repeat.value}».`);
      plan.passes = passes;
      i += repeat.length;
    } else if (workers !== null || /^-j./.test(argv[i]!)) {
      // Todos comparten la base, y el reintento de uno la vacía.
      throw new Error("Los E2E corren de uno en uno: la base es la misma para todos.");
    } else {
      plan.args.push(argv[i]!);
      i += 1;
    }
  }
  return plan;
}
