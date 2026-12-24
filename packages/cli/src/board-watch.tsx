// `foco board watch` (FLUJO §14): las columnas en la terminal, vueltas a leer con cada evento del canal
// del tablero. Un evento solo dice que algo cambió: los datos se piden a la API, con los permisos de hoy.
import { boardChannel } from "@foco/core/realtime-protocol";
import { Box, render, Text, useInput, useStdin } from "ink";
import { useSyncExternalStore } from "react";
import { type BoardContent, boardContent, TRUNCATED } from "./board";
import { listenTo } from "./channel";
import { passing } from "./errors";
import { dueText } from "./fields";
import type { Io } from "./io";
import { plain } from "./output";
import type { Board } from "./refs";
import type { Session } from "./session";

/** Los eventos seguidos se juntan en una lectura. */
const GATHER_MS = 100;
const MAX_RETRY_MS = 30_000;

interface View {
  board: BoardContent;
  offline: boolean;
}

function Screen(props: {
  view: () => View;
  subscribe: (listener: () => void) => () => void;
  leave: () => void;
}) {
  const { board, offline } = useSyncExternalStore(props.subscribe, props.view);
  const { isRawModeSupported } = useStdin();
  useInput(
    (input, key) => {
      if (input === "q" || (key.ctrl && input === "c")) props.leave();
    },
    { isActive: isRawModeSupported },
  );
  return (
    <Box flexDirection="column">
      <Text wrap="truncate-end" bold>
        {plain(board.project)} / {plain(board.name)}
      </Text>
      {board.columns.map((column) => (
        <Box key={column.columnId} flexDirection="column" marginTop={1}>
          <Text wrap="truncate-end">
            {plain(column.name)} ({column.tasks.length})
          </Text>
          {column.tasks.map((task) => (
            <Text key={task.taskId} wrap="truncate-end">
              {[
                ` ${task.key}`,
                plain(task.title),
                task.assignees.map((handle) => `@${plain(handle)}`).join(" "),
                dueText(task),
              ]
                .filter(Boolean)
                .join("  ")}
            </Text>
          ))}
        </Box>
      ))}
      {board.truncated ? <Text>{TRUNCATED.trim()}</Text> : null}
      {offline ? <Text>Sin conexión: se vuelve a intentar.</Text> : null}
      {isRawModeSupported ? <Text dimColor>[q] salir</Text> : null}
    </Box>
  );
}

/** Dibuja el tablero hasta que se sale; se rechaza si deja de poder verse. */
export async function watchBoard(io: Io, session: Session, found: Board): Promise<void> {
  const closing = new AbortController();
  const { signal } = closing;
  let view: View = { board: await boardContent(session, found), offline: false };
  const listeners = new Set<() => void>();
  const show = (next: Partial<View>) => {
    view = { ...view, ...next };
    for (const listener of listeners) listener();
  };
  const { promise: done, resolve, reject } = Promise.withResolvers<void>();
  const close = (settle: () => void) => {
    if (signal.aborted) return;
    closing.abort();
    settle();
  };
  const leave = () => close(resolve);
  const fail = (error: unknown) => close(() => reject(error as Error));

  let stale = false;
  let reading = false;
  async function refresh(): Promise<void> {
    stale = true;
    if (reading) return;
    reading = true;
    let wait = GATHER_MS;
    while (stale && !signal.aborted) {
      await io.sleep(wait, signal);
      if (signal.aborted) return;
      stale = false;
      try {
        show({ board: await boardContent(session, found, signal) });
        wait = GATHER_MS;
      } catch (error) {
        if (!passing(error)) return fail(error);
        stale = true;
        wait = Math.min(MAX_RETRY_MS, Math.max(1_000, wait * 2));
      }
    }
    reading = false;
  }

  const ignore = io.onInterrupt(leave);
  /** La primera vez que se sabe si hay conexión o no. */
  const linked = Promise.withResolvers<void>();
  void listenTo(
    io,
    { ...session.socket, channel: boardChannel(found.boardId) },
    {
      changed: () => void refresh(),
      online: (yes) => {
        show({ offline: !yes });
        linked.resolve();
      },
    },
    signal,
  ).catch(fail);
  let app: ReturnType<typeof render> | undefined;
  try {
    // Lo que se ve ya sigue al tablero; sin conexión, se dibuja igual y lo dice.
    await Promise.race([linked.promise, done]);
    if (!signal.aborted) {
      app = render(
        <Screen
          view={() => view}
          subscribe={(listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
          }}
          leave={leave}
        />,
        // Ctrl+C lo trata la pantalla. Aquí ya se sabe que hay terminal, aunque el entorno diga `CI`.
        { ...io.screen, exitOnCtrlC: false, patchConsole: false, interactive: true },
      );
    }
    await done;
  } finally {
    ignore();
    app?.unmount();
    await app?.waitUntilExit();
  }
}
