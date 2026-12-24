"use client";

// `/foco` (FLUJO §12): la sesión en curso o, sin ella, iniciar una. Si la empezó otro cliente se ve
// aquí igual. Tras un foco propone el descanso; «Ahora no» deja empezar otro.
import type { FocusState } from "@foco/core";
import { MAX_SESSION_MINUTES } from "@foco/core/focus-forms";
import { useQuery } from "@tanstack/react-query";
import { Bell, ChartColumn, Coffee, Pause, Play, Settings2, Square, Timer } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { FormMessage } from "../account/account-shell";
import { useTRPC } from "../api/trpc";
import { taskPath } from "../shell/paths";
import { Button, buttonClass } from "../ui/button";
import { TextField } from "../ui/text-field";
import { askForNotices, type NoticePermission, noticePermission } from "./alarm";
import { clockText } from "./clock";
import { useDuration } from "./duration";
import { FocusRing } from "./focus-ring";
import {
  type FocusProblem,
  type StartInput,
  useFocus,
  useFocusProblem,
  useRemaining,
} from "./focus-provider";

type Active = NonNullable<FocusState["session"]>;

function ActiveSession({
  state,
  session,
  busy,
  onAct,
}: {
  state: FocusState;
  session: Active;
  busy: boolean;
  onAct: (action: "pause" | "resume" | "stop" | "discard") => void;
}) {
  const t = useTranslations("focus");
  const left = useRemaining(state) ?? 0;
  const paused = session.status === "paused";
  const { kind, task } = session;
  const planned = session.plannedMinutes * 60_000;
  const label = paused ? "paused" : kind === "focus" ? "inFocus" : "inBreak";
  return (
    <div className="flex flex-col items-center gap-5">
      <div className="relative flex size-64 flex-col items-center justify-center gap-1">
        <FocusRing left={left / planned} kind={kind} />
        <p className="text-sm font-semibold">{t(label)}</p>
        <p
          data-testid="contador"
          data-user-content
          className={`text-counter font-semibold tabular-nums ${kind === "focus" ? "text-focus-text" : ""}`}
        >
          {clockText(left)}
        </p>
        <p className="text-muted-foreground text-sm tabular-nums">
          {t("of", { total: clockText(planned) })}
        </p>
      </div>
      <div className="flex max-w-full flex-col items-center gap-1 text-center">
        {task === null ? null : task.visible ? (
          <Link
            href={taskPath(task.key)}
            className="text-link inline-flex min-h-11 max-w-full items-center gap-2 underline"
          >
            <span className="shrink-0 font-mono text-sm" data-user-content>
              {task.key}
            </span>
            <span className="truncate" dir="auto" data-user-content>
              {task.title}
            </span>
          </Link>
        ) : (
          <p className="text-muted-foreground">{t("hiddenTask")}</p>
        )}
        <p className="text-muted-foreground text-sm">
          {kind === "focus"
            ? t(state.next.longBreak ? "cycleLong" : "cycleShort", {
                index: session.cycleIndex,
                every: state.longBreakEvery,
              })
            : t("afterBreak")}
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-3">
        <Button
          variant={paused ? "focus" : "secondary"}
          aria-disabled={busy}
          onClick={() => onAct(paused ? "resume" : "pause")}
        >
          {paused ? (
            <Play aria-hidden="true" className="size-5" />
          ) : (
            <Pause aria-hidden="true" className="size-5" />
          )}
          {t(paused ? "resume" : "pause")}
        </Button>
        <Button variant="secondary" aria-disabled={busy} onClick={() => onAct("stop")}>
          <Square aria-hidden="true" className="size-5" />
          {t(kind === "focus" ? "stop" : "skip")}
        </Button>
      </div>
      {kind === "focus" ? (
        <Button variant="ghost" aria-disabled={busy} onClick={() => onAct("discard")}>
          {t("discard")}
        </Button>
      ) : null}
    </div>
  );
}

/** Iniciar un foco, con o sin tarea. Las asignadas se sugieren; vale cualquiera que se pueda leer. */
function StartForm({
  state,
  workspaceId,
  busy,
  onStart,
}: {
  state: FocusState;
  workspaceId: string | null;
  busy: boolean;
  onStart: (input: StartInput) => void;
}) {
  const t = useTranslations("focus");
  const trpc = useTRPC();
  /** `null` hasta que se edita: entonces manda el ajuste, aunque cambie en otra pestaña. */
  const [edited, setMinutes] = useState<string | null>(null);
  const minutes = edited ?? String(state.focusMinutes);
  const [task, setTask] = useState("");
  const [invalid, setInvalid] = useState(false);
  const { data: mine } = useQuery({
    ...trpc.tasks.mine.queryOptions({ workspaceId: workspaceId ?? "" }),
    enabled: workspaceId !== null,
  });
  const suggestions = Object.values(mine?.groups ?? {}).flat();
  function submit(event: FormEvent) {
    event.preventDefault();
    const value = Number(minutes);
    if (!/^\d{1,3}$/.test(minutes.trim()) || value < 1 || value > MAX_SESSION_MINUTES) {
      setInvalid(true);
      return;
    }
    if (busy) return;
    const taskId = task.trim();
    onStart({ kind: "focus", minutes: value, ...(taskId === "" ? {} : { taskId }) });
  }
  return (
    <form
      method="post"
      noValidate
      onSubmit={submit}
      className="flex w-full max-w-sm flex-col gap-4"
    >
      <TextField
        id="foco-tarea"
        label={t("task")}
        hint={t("taskHint")}
        autoComplete="off"
        maxLength={64}
        list="foco-tareas"
        value={task}
        onChange={(event) => setTask(event.target.value)}
      />
      <datalist id="foco-tareas">
        {suggestions.map((item) => (
          <option key={item.id} value={item.key} data-user-content>
            {item.title}
          </option>
        ))}
      </datalist>
      <TextField
        id="foco-minutos"
        label={t("minutes")}
        inputMode="numeric"
        autoComplete="off"
        maxLength={3}
        value={minutes}
        onChange={(event) => {
          setMinutes(event.target.value);
          setInvalid(false);
        }}
        error={invalid ? t("minutesInvalid", { max: MAX_SESSION_MINUTES }) : undefined}
      />
      <Button type="submit" variant="focus" aria-disabled={busy}>
        <Timer aria-hidden="true" className="size-5" />
        {t("startFocus")}
      </Button>
    </form>
  );
}

/** Lo de hoy, según la zona horaria de la cuenta. */
function Today() {
  const t = useTranslations("focus");
  const duration = useDuration();
  const trpc = useTRPC();
  const { data } = useQuery({
    ...trpc.focus.stats.queryOptions({ days: 1 }),
    refetchOnWindowFocus: true,
  });
  return (
    <p className="text-muted-foreground min-h-6 text-sm">
      {data === undefined
        ? null
        : t("todayTotal", { time: duration(data.ms), sessions: data.sessions })}
    </p>
  );
}

/** Pedir permiso solo cuando alguien lo pulsa: un aviso inesperado se rechaza para siempre. */
function Notices() {
  const t = useTranslations("focus");
  const [permission, setPermission] = useState<NoticePermission | null>(null);
  useEffect(() => setPermission(noticePermission()), []);
  if (permission === "default") {
    return (
      <Button
        variant="ghost"
        onClick={() => void askForNotices().then(setPermission, () => undefined)}
      >
        <Bell aria-hidden="true" className="size-5" />
        {t("allowNotices")}
      </Button>
    );
  }
  return permission === "denied" ? (
    <p className="text-muted-foreground text-sm">{t("noticesDenied")}</p>
  ) : null;
}

export function FocusScreen({ workspaceId }: { workspaceId: string | null }) {
  const t = useTranslations("focus");
  const problemText = useFocusProblem();
  const focus = useFocus();
  const [problem, setProblem] = useState<FocusProblem | null>(null);
  /** La sesión tras la que se dijo «Ahora no». */
  const [declined, setDeclined] = useState(false);
  const region = useRef<HTMLElement>(null);
  const state = focus?.state ?? null;
  const sessionId = state?.session?.id ?? null;
  // Al empezar o terminar cambian los controles: quien pulsó uno que ya no está sigue aquí. Si el
  // cambio viene de otra pestaña o del CLI, el foco no se mueve.
  const seen = useRef(sessionId);
  const acted = useRef(false);
  useEffect(() => {
    if (seen.current === sessionId) return;
    seen.current = sessionId;
    setDeclined(false);
    const lost = document.activeElement === null || document.activeElement === document.body;
    if (acted.current && lost) region.current?.focus({ preventScroll: true });
    acted.current = false;
  }, [sessionId]);

  const report = (outcome: Promise<FocusProblem | null>) => {
    acted.current = true;
    setProblem(null);
    void outcome.then((found) => {
      if (found !== null) acted.current = false;
      setProblem(found);
    });
  };
  const proposing = state !== null && state.session === null && state.next.kind === "break";
  return (
    <section
      ref={region}
      tabIndex={-1}
      aria-label={t("region")}
      className="border-border bg-card mx-auto flex min-h-[32rem] w-full max-w-xl flex-col items-center justify-center gap-5 rounded-surface border p-4 outline-offset-4 md:p-8"
    >
      {problem === null ? null : <FormMessage kind="error">{problemText(problem)}</FormMessage>}
      {focus?.failed === true ? (
        <div className="flex flex-col items-center gap-3">
          <FormMessage kind="error">{t("loadFailed")}</FormMessage>
          <Button variant="secondary" onClick={focus.retry}>
            {t("retry")}
          </Button>
        </div>
      ) : focus === null || state === null ? (
        <p className="text-muted-foreground">{t("loading")}</p>
      ) : state.session !== null ? (
        <ActiveSession
          state={state}
          session={state.session}
          busy={focus.busy}
          onAct={(action) => {
            if (!focus.busy) report(focus[action]());
          }}
        />
      ) : proposing && !declined ? (
        <div className="flex flex-col items-center gap-4 text-center">
          <Coffee aria-hidden="true" className="text-link size-10" />
          <h2 className="text-xl font-semibold">{t("breakTitle")}</h2>
          <p className="text-muted-foreground">
            {t(state.next.longBreak ? "breakLong" : "breakShort", { minutes: state.next.minutes })}
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Button
              aria-disabled={focus.busy}
              onClick={() => {
                if (!focus.busy) report(focus.start({ kind: "break" }));
              }}
            >
              {t("startBreak")}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setDeclined(true);
                region.current?.focus({ preventScroll: true });
              }}
            >
              {t("notNow")}
            </Button>
          </div>
        </div>
      ) : (
        <StartForm
          state={state}
          workspaceId={workspaceId}
          busy={focus.busy}
          onStart={(input) => report(focus.start(input))}
        />
      )}
      <Today />
      <Notices />
      <nav aria-label={t("more")} className="flex flex-wrap justify-center gap-2">
        <Link href="/foco/estadisticas" className={buttonClass("ghost")}>
          <ChartColumn aria-hidden="true" className="size-5" />
          {t("statsLink")}
        </Link>
        <Link href="/ajustes/foco" className={buttonClass("ghost")}>
          <Settings2 aria-hidden="true" className="size-5" />
          {t("settingsLink")}
        </Link>
      </nav>
    </section>
  );
}
