"use client";

// La sesión de foco de la cuenta para toda la app (FLUJO §12): una sola lectura que comparten la
// pantalla, la barra lateral y las tarjetas; se vuelve a leer con cada evento del canal `user:`, así
// que todas las pestañas y el CLI ven la misma. Al llegar a cero la cierra el worker; aquí solo se
// avisa.
import type { FocusState } from "@foco/core";
import { taskChannel, userChannel } from "@foco/core/realtime-protocol";
import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { apiError } from "../api/errors";
import { useTRPC } from "../api/trpc";
import { refreshQueries } from "../realtime/refresh-queries";
import { useChannels, useConnection } from "../realtime/realtime-provider";
import { useToasts } from "../ui/toast";
import { alarm, prepareSound } from "./alarm";
import { arrived, newest, remainingMs } from "./clock";

const FOCUS_PATH = "/foco";
/** Con el tiempo real cortado se pregunta cada tanto. */
const OFFLINE_POLL_MS = 15_000;
/** Al llegar a cero, el worker la cierra en un segundo o dos: se pregunta hasta que lo haga. */
const ZERO_POLL_MS = 2_000;
/** Más tarde que esto (el equipo estuvo suspendido) ya no se avisa. */
const LATE_MS = 60_000;

export type FocusProblem =
  "taken" | "gone" | "changed" | "task" | "trashed" | "archived" | "minutes" | "failed";

export interface StartInput {
  kind: "focus" | "break";
  minutes?: number;
  taskId?: string;
}

interface Focus {
  /** `null` mientras no se sabe. */
  state: FocusState | null;
  /** No se pudo leer y no hay nada que mostrar. */
  failed: boolean;
  retry: () => void;
  busy: boolean;
  /** Devuelven el problema, o `null` si se hizo. */
  start: (input: StartInput) => Promise<FocusProblem | null>;
  pause: () => Promise<FocusProblem | null>;
  resume: () => Promise<FocusProblem | null>;
  stop: () => Promise<FocusProblem | null>;
  discard: () => Promise<FocusProblem | null>;
}

const FocusContext = createContext<Focus | null>(null);

/** `null` fuera del marco de la app. */
export const useFocus = (): Focus | null => useContext(FocusContext);

function problemOf(error: unknown): FocusProblem {
  const { code, reason } = apiError(error);
  if (reason === "focus_active") return "taken";
  if (reason === "no_focus_session" || reason === "focus_finished") return "gone";
  if (reason === "focus_changed") return "changed";
  if (reason === "task_trashed") return "trashed";
  if (reason === "project_archived") return "archived";
  if (code === "NOT_FOUND") return "task";
  if (reason === "minutes_invalid") return "minutes";
  return "failed";
}

/** La última que se vio, aunque se cambie de página: cada una monta su propio marco. */
const lastSeen = new WeakMap<QueryClient, FocusState>();

/** Avisa si la sesión que se veía llegó a cero y ya no está. */
function useAlarm(state: FocusState | null, start: Focus["start"]) {
  const t = useTranslations("focus");
  const { toast } = useToasts();
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    if (state === null) return;
    const before = lastSeen.get(queryClient);
    lastSeen.set(queryClient, state);
    const { ended, next, sound } = state;
    if (ended === null || before?.session?.id !== ended.id) return;
    // Quien la detuvo antes o la descartó no necesita aviso.
    if (!ended.finished || ended.agoMs > LATE_MS) return;
    const { kind } = ended;
    const title = t(`ended.${kind}`);
    const following =
      state.session !== null
        ? t("ended.auto")
        : kind === "focus"
          ? t("ended.breakNext", { minutes: next.minutes })
          : t("ended.focusNext");
    void alarm(ended.id, { title, body: following, sound });
    if (pathname === FOCUS_PATH || state.session !== null) return;
    toast({
      message: `${title} ${following}`,
      action:
        kind === "focus"
          ? { label: t("startBreak"), run: () => void start({ kind: "break" }) }
          : { label: t("open"), run: () => router.push(FOCUS_PATH) },
    });
  }, [pathname, queryClient, router, start, state, t, toast]);
}

export function FocusProvider({
  userId,
  children,
}: {
  userId: string | null;
  children: ReactNode;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const connection = useConnection();
  const options = trpc.focus.status.queryOptions();
  const { queryKey } = options;
  const offline = userId === null || connection !== "online";
  const { data, isError, refetch } = useQuery({
    ...options,
    staleTime: 0,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
    refetchInterval: offline ? OFFLINE_POLL_MS : false,
  });
  const state = data ?? null;
  if (state !== null) arrived(state);

  const refresh = useMemo(
    () => refreshQueries(queryClient, trpc.focus.pathFilter()),
    [queryClient, trpc],
  );
  useChannels(userId === null ? [] : [userChannel(userId)], {
    event: (event) => {
      if (event.type.startsWith("pomodoro.")) refresh();
    },
    resync: refresh,
  });
  // La tarea de la sesión puede cambiar de título, ir a la papelera o dejar de verse.
  const task = state?.session?.task;
  useChannels(userId !== null && task?.visible === true ? [taskChannel(task.taskId)] : [], {
    event: (event) => {
      if (event.type.startsWith("task.")) refresh();
    },
    lost: refresh,
  });

  // Al llegar a cero, hasta que el worker la cierre; y al despertar de una suspensión, durante la que
  // el reloj de la página pudo pararse.
  useEffect(() => {
    if (state?.session?.status !== "running") return;
    let last = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      const slept = Math.abs(now - last) > ZERO_POLL_MS + 10_000;
      last = now;
      if (slept || remainingMs(state, performance.now()) === 0) {
        void queryClient.invalidateQueries({ queryKey });
      }
    }, ZERO_POLL_MS);
    return () => clearInterval(timer);
  }, [queryClient, queryKey, state]);

  const start = useMutation(trpc.focus.start.mutationOptions());
  const pause = useMutation(trpc.focus.pause.mutationOptions());
  const resume = useMutation(trpc.focus.resume.mutationOptions());
  const stop = useMutation(trpc.focus.stop.mutationOptions());
  const discard = useMutation(trpc.focus.discard.mutationOptions());
  const [busy, setBusy] = useState(false);

  const run = useCallback(
    async (change: () => Promise<FocusState>): Promise<FocusProblem | null> => {
      setBusy(true);
      try {
        const after = await change();
        arrived(after);
        // Una lectura de antes del cambio no puede pisarlo.
        await queryClient.cancelQueries({ queryKey });
        queryClient.setQueryData<FocusState>(queryKey, (known) => newest(known, after));
        void queryClient.invalidateQueries(trpc.focus.stats.pathFilter());
        return null;
      } catch (error) {
        void queryClient.invalidateQueries({ queryKey });
        return problemOf(error);
      } finally {
        setBusy(false);
      }
    },
    [queryClient, queryKey, trpc],
  );

  const startRun = start.mutateAsync;
  const begin = useCallback(
    (input: StartInput) => {
      prepareSound();
      return run(() => startRun(input));
    },
    [run, startRun],
  );
  const sessionId = state?.session?.id;
  const pauseRun = pause.mutateAsync;
  const resumeRun = resume.mutateAsync;
  const stopRun = stop.mutateAsync;
  const discardRun = discard.mutateAsync;
  const failed = state === null && isError;
  const value = useMemo<Focus>(() => {
    const target = sessionId === undefined ? {} : { sessionId };
    return {
      state,
      failed,
      retry: () => void refetch(),
      busy,
      start: begin,
      pause: () => run(() => pauseRun(target)),
      resume: () => {
        prepareSound();
        return run(() => resumeRun(target));
      },
      stop: () => run(() => stopRun(target)),
      discard: () => run(() => discardRun(target)),
    };
  }, [
    state,
    failed,
    refetch,
    busy,
    begin,
    run,
    sessionId,
    pauseRun,
    resumeRun,
    stopRun,
    discardRun,
  ]);
  useAlarm(state, begin);
  return <FocusContext.Provider value={value}>{children}</FocusContext.Provider>;
}

/** Lo que falta, por segundos; `null` sin sesión. */
export function useRemaining(state: FocusState | null): number | null {
  const read = () => {
    const left = state === null ? null : remainingMs(state, performance.now());
    return left === null ? null : Math.ceil(left / 1000) * 1000;
  };
  const [shown, setShown] = useState<{ state: FocusState | null; left: number | null }>(() => ({
    state,
    left: read(),
  }));
  const running = state?.session?.status === "running";
  useEffect(() => {
    const tick = () => {
      const left = state === null ? null : remainingMs(state, performance.now());
      const seconds = left === null ? null : Math.ceil(left / 1000) * 1000;
      setShown((known) =>
        known.state === state && known.left === seconds ? known : { state, left: seconds },
      );
    };
    tick();
    if (!running) return;
    // Más a menudo que un segundo: así ningún segundo dura el doble. Solo se repinta si cambia.
    const timer = setInterval(tick, 200);
    return () => clearInterval(timer);
  }, [running, state]);
  return shown.state === state ? shown.left : read();
}

/** El texto de cada problema. */
export function useFocusProblem(): (problem: FocusProblem) => string {
  const t = useTranslations("focus.problem");
  return (problem) => t(problem);
}
