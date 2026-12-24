// Seguir una sesión hasta que termina, aquí o en otro cliente: pregunta al servidor cada pocos segundos
// y, al llegar a cero, cada uno, porque quien la cierra es el worker (TRD §11). Un corte de red no la
// pierde: la cuenta sigue con lo último que se supo y se vuelve a preguntar.
import { type FocusState, remainingMs } from "./clock";
import { CliError, EXIT, passing } from "./errors";
import type { Io } from "./io";
import type { Session } from "./session";

const EVERY_MS = 5_000;
const AT_ZERO_MS = 1_000;
const MAX_WAIT_MS = 15_000;
/** Con la cuenta a cero y sin servidor, unos cinco minutos hasta rendirse. */
const MAX_FAILURES = 20;

export interface View {
  state: FocusState;
  /** Cuándo llegó, en `io.now()`. */
  takenAt: number;
  offline: boolean;
  /** Por qué no se pudo lo último que se pidió. */
  problem: string | null;
}

export interface Outcome {
  /** Llegó a cero; se cerró antes; terminó sin que se sepa cómo, porque desde entonces acabó otra; o
   * se dejó de mirar y sigue en marcha. */
  how: "finished" | "ended" | "unknown" | "left";
  state: FocusState;
}

export interface Follower {
  view(): View;
  subscribe(listener: () => void): () => void;
  outcome: Promise<Outcome>;
  toggle(): Promise<void>;
  stop(): Promise<void>;
  leave(): void;
}

/** Entre estados manda la hora del servidor, entera: trae microsegundos, que `Date.parse` pierde. */
const olderThan = (state: FocusState, seen: FocusState) =>
  Temporal.Instant.compare(state.serverNow, seen.serverNow) < 0;

export function follow(io: Io, session: Session, first: FocusState): Follower {
  const followed = first.session;
  if (followed === null) throw new Error("no hay sesión que seguir");
  const { id } = followed;
  let view: View = { state: first, takenAt: io.now(), offline: false, problem: null };
  const listeners = new Set<() => void>();
  const closing = new AbortController();
  const { promise: outcome, resolve, reject } = Promise.withResolvers<Outcome>();

  const show = (next: Partial<View>) => {
    view = { ...view, ...next };
    for (const listener of listeners) listener();
  };
  const close = (settle: () => void) => {
    if (closing.signal.aborted) return;
    closing.abort();
    settle();
  };
  const left = () => {
    const { session: current } = view.state;
    return current === null ? 0 : remainingMs(current, view.takenAt, io.now());
  };

  /** Sube al pedir un cambio y al contestarse: una lectura que se cruzó con él no vale, traiga la
   * hora que traiga. */
  let version = 0;
  /** El último cambio pedido y el último que se ha visto contestado. */
  let asked = 0;
  let applied = 0;

  function take(state: FocusState): void {
    if (closing.signal.aborted) return;
    if (state.session?.id === id) {
      show({ state, takenAt: io.now(), offline: false });
      return;
    }
    const known = state.ended?.id === id ? state.ended : null;
    const how = known === null ? "unknown" : known.finished ? "finished" : "ended";
    close(() => resolve({ how, state }));
  }

  async function poll(): Promise<void> {
    let failures = 0;
    while (!closing.signal.aborted) {
      const wait =
        failures > 0
          ? Math.min(MAX_WAIT_MS, AT_ZERO_MS * 2 ** failures)
          : Math.min(EVERY_MS, Math.max(AT_ZERO_MS, left()));
      await io.sleep(wait, closing.signal);
      if (closing.signal.aborted) return;
      try {
        const { signal } = closing;
        const sent = version;
        const state = await session.focus((api) => api.focus.status.query(undefined, { signal }));
        failures = 0;
        if (sent === version && !olderThan(state, view.state)) take(state);
      } catch (error) {
        // Al dejar de mirar se corta también lo que estaba preguntando.
        if (closing.signal.aborted) return;
        failures += 1;
        if (!passing(error) || (left() === 0 && failures >= MAX_FAILURES)) {
          close(() => reject(error as Error));
          return;
        }
        show({ offline: true });
      }
    }
  }
  void poll();

  async function change(send: Parameters<typeof session.focus<FocusState>>[0]): Promise<void> {
    const order = ++asked;
    version += 1;
    try {
      const state = await session.focus(send);
      // La respuesta de un cambio pedido antes que otro ya contestado llega tarde.
      if (order < applied) return;
      applied = order;
      show({ problem: null });
      // Una lectura posterior pudo traer ya lo que otro cliente hizo después: la sesión no vuelve atrás.
      // Que ha terminado sí se atiende siempre.
      if (!olderThan(state, view.state) || state.session?.id !== id) take(state);
    } catch (error) {
      if (!(error instanceof CliError)) throw error;
      if ([EXIT.unauthenticated, EXIT.forbidden].some((code) => code === error.exitCode)) {
        close(() => reject(error));
      } else {
        show({ problem: error.message });
      }
    } finally {
      version += 1;
    }
  }

  return {
    view: () => view,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    outcome,
    toggle: () =>
      view.state.session?.status === "paused"
        ? change((api) => api.focus.resume.mutate({ sessionId: id }))
        : change((api) => api.focus.pause.mutate({ sessionId: id })),
    stop: () => change((api) => api.focus.stop.mutate({ sessionId: id })),
    leave: () => close(() => resolve({ how: "left", state: view.state })),
  };
}
