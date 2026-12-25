// `foco board watch` (FLUJO §14): las columnas en la terminal, vueltas a leer con cada evento del canal
// del tablero. Un evento solo dice que algo cambió: los datos se piden a la API, con los permisos de hoy.
import { boardChannel } from "@foco/core/realtime-protocol";
import { Box, render, Text, useInput, useStdin } from "ink";
import { useSyncExternalStore } from "react";
import { type BoardContent, boardContent, countOf, fitTasks } from "./board";
import { listenTo } from "./channel";
import { passing } from "./errors";
import { dueText } from "./fields";
import type { Io } from "./io";
import { plain } from "./output";
import type { Session } from "./session";

/** Los eventos seguidos se juntan en una lectura. */
const GATHER_MS = 100;
const MAX_RETRY_MS = 30_000;
/** Lo que ningún evento del tablero cuenta (un proyecto que cambia de nombre, un día que acaba) se ve en
 * la lectura siguiente, que no tarda más de esto. */
const REREAD_MS = 60_000;

interface View {
  board: BoardContent;
  offline: boolean;
}

function Screen(props: {
  /** Las líneas de la terminal. */
  rows: number;
  view: () => View;
  subscribe: (listener: () => void) => () => void;
  leave: () => void;
}) {
  const { board, offline } = useSyncExternalStore(props.subscribe, props.view);
  const { isRawModeSupported } = useStdin();
  // Lo que no cabe en la terminal Ink no lo puede borrar, y cada cambio quedaría dibujado debajo del
  // anterior. Las tareas se reparten las líneas que dejan el nombre, las columnas, los dos avisos (con
  // su sitio siempre reservado, para que nada salte) y una libre al final. Si no caben ni las columnas,
  // otra línea dice cuántas faltan.
  const room = props.rows - 4;
  const all = board.columns.length;
  const shown = all <= room ? all : Math.max(0, room - 1);
  const gap = 2 * all <= room ? 1 : 0;
  const columns = fitTasks(board.columns.slice(0, shown), room - shown * (1 + gap));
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
      {columns.map((column) => (
        <Box key={column.columnId} flexDirection="column" marginTop={gap}>
          <Text wrap="truncate-end">
            {plain(column.name)} ({countOf(column)})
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
      {shown < all ? (
        <Text wrap="truncate-end">
          Y {all - shown === 1 ? "1 columna" : `${all - shown} columnas`} más, que no caben.
        </Text>
      ) : null}
      {offline ? <Text wrap="truncate-end">Sin conexión: se vuelve a intentar.</Text> : null}
      {isRawModeSupported ? (
        <Text wrap="truncate-end" dimColor>
          [q] salir
        </Text>
      ) : null}
    </Box>
  );
}

/** Dibuja el tablero hasta que se sale; se rechaza si deja de poder verse. */
export async function watchBoard(io: Io, session: Session, boardId: string): Promise<void> {
  const closing = new AbortController();
  const { signal } = closing;
  let view: View = { board: await boardContent(session, boardId), offline: false };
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

  // El tablero está al día si hay conexión y se ha leído después de lo último que la puso en duda: una
  // suscripción o una lectura fallida (TRD D83).
  let connected = true;
  /** Cambios avisados; los que ya recoge lo dibujado; y los que hay que recoger para darlo por bueno. */
  let changes = 0;
  let drawn = 0;
  let needed = 0;
  const offline = () => !connected || drawn < needed;

  let stale = false;
  let reading = false;
  async function refresh(): Promise<void> {
    changes += 1;
    stale = true;
    if (reading) return;
    reading = true;
    let wait = GATHER_MS;
    while (stale && !signal.aborted) {
      await io.sleep(wait, signal);
      if (signal.aborted) return;
      stale = false;
      const sent = changes;
      try {
        const board = await boardContent(session, boardId, signal);
        drawn = sent;
        show({ board, offline: offline() });
        wait = GATHER_MS;
      } catch (error) {
        if (!passing(error)) return fail(error);
        stale = true;
        needed = changes;
        show({ offline: offline() });
        wait = Math.min(MAX_RETRY_MS, Math.max(1_000, wait * 2));
      }
    }
    reading = false;
  }

  void (async () => {
    while (!signal.aborted) {
      await io.sleep(REREAD_MS, signal);
      if (!signal.aborted) void refresh();
    }
  })();

  const ignore = io.onInterrupt(leave);
  /** La primera vez que se sabe si hay conexión o no. */
  const linked = Promise.withResolvers<void>();
  void listenTo(
    io,
    { ...session.socket, channel: boardChannel(boardId) },
    {
      changed: () => void refresh(),
      online: (yes) => {
        connected = yes;
        // Con una lectura en camino (la de un `resync`), suscrito no es todavía al día.
        if (yes && reading) needed = changes;
        show({ offline: offline() });
        linked.resolve();
      },
    },
    signal,
  ).catch(fail);
  let app: ReturnType<typeof render> | undefined;
  const { stdout } = io.screen;
  const screen = () => (
    <Screen
      rows={stdout.rows || 24}
      view={() => view}
      subscribe={(listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      }}
      leave={leave}
    />
  );
  // Antes que Ink, que al cambiar el tamaño repinta lo que haya: el cuadro de la terminal de antes, si
  // es más alto que la de ahora, se saldría de ella y quedaría repetido por encima.
  const resize = () => app?.rerender(screen());
  stdout.on("resize", resize);
  try {
    // Lo que se ve ya sigue al tablero; sin conexión, se dibuja igual y lo dice.
    await Promise.race([linked.promise, done]);
    if (!signal.aborted) {
      app = render(
        screen(),
        // Ctrl+C lo trata la pantalla. Aquí ya se sabe que hay terminal, aunque el entorno diga `CI`.
        { ...io.screen, exitOnCtrlC: false, patchConsole: false, interactive: true },
      );
    }
    await done;
  } finally {
    ignore();
    stdout.off("resize", resize);
    app?.unmount();
    await app?.waitUntilExit();
  }
}
