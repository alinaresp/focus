// La cuenta atrás de `--wait` y `status --watch` (FLUJO §14), con las teclas de pausar y detener.
import { Box, render, Text, useInput, useStdin } from "ink";
import { useEffect, useReducer, useSyncExternalStore } from "react";
import { clockText, type FocusSession, remainingMs } from "./clock";
import { follow, type Follower, type Outcome } from "./follow";
import type { FocusState } from "./clock";
import type { Io } from "./io";
import { plain } from "./output";
import type { Session } from "./session";

/** El naranja del foco (DESIGN-SYSTEM §2), que solo lleva él. */
const FOCUS_COLOR = "#FB923C";
const BAR = 25;

export const kindName = (kind: FocusSession["kind"]): string =>
  kind === "focus" ? "Foco" : "Descanso";

/** «Foco · FOC-42 Título»: de una tarea que hoy no se puede ver, no se dice cuál es. */
export const sessionTitle = ({ kind, task }: Pick<FocusSession, "kind" | "task">): string =>
  task === null
    ? kindName(kind)
    : `${kindName(kind)} · ${task.visible ? `${task.key} ${plain(task.title)}` : "tarea no disponible"}`;

export function Countdown({ follower, now }: { follower: Follower; now: () => number }) {
  const { state, takenAt, offline, problem } = useSyncExternalStore(
    follower.subscribe,
    follower.view,
  );
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, []);
  const { isRawModeSupported } = useStdin();
  useInput(
    (input, key) => {
      if (input === "p") void follower.toggle();
      else if (input === "s") void follower.stop();
      else if (input === "q" || (key.ctrl && input === "c")) follower.leave();
    },
    { isActive: isRawModeSupported },
  );
  const { session } = state;
  if (session === null) return null;
  const left = remainingMs(session, takenAt, now());
  const planned = session.plannedMinutes * 60_000;
  const full = Math.min(BAR, Math.ceil((left / planned) * BAR));
  const color = session.kind === "focus" ? { color: FOCUS_COLOR } : {};
  const paused = session.status === "paused";
  return (
    <Box flexDirection="column">
      <Text wrap="truncate-end">
        <Text {...color}>●</Text> {sessionTitle(session)}
      </Text>
      <Text>
        {"  "}
        <Text {...color}>{"█".repeat(full)}</Text>
        {"░".repeat(BAR - full)} {clockText(left)} de {clockText(planned)}
        {paused ? " · en pausa" : ""}
      </Text>
      {isRawModeSupported ? (
        <Text dimColor>
          {"  "}[p] {paused ? "reanudar" : "pausar"} [s] detener [q] salir sin detener
        </Text>
      ) : null}
      {offline ? <Text>{"  "}Sin conexión: la sesión sigue y se vuelve a intentar.</Text> : null}
      {problem === null ? null : (
        <Text>
          {"  "}
          {plain(problem)}
        </Text>
      )}
    </Box>
  );
}

/** Espera a que la sesión termine; con terminal, dibujándola. */
export async function watch(io: Io, session: Session, first: FocusState): Promise<Outcome> {
  const follower = follow(io, session, first);
  const ignore = io.onInterrupt(follower.leave);
  try {
    return await (io.outTty ? drawn(io, follower) : follower.outcome);
  } finally {
    ignore();
  }
}

async function drawn(io: Io, follower: Follower): Promise<Outcome> {
  const app = render(<Countdown follower={follower} now={io.now} />, {
    ...io.screen,
    // Con sus teclas, Ctrl+C no llega como señal: deja de mirar igual, y lo dice.
    exitOnCtrlC: false,
    patchConsole: false,
  });
  try {
    return await follower.outcome;
  } finally {
    app.clear();
    app.unmount();
    await app.waitUntilExit();
  }
}
