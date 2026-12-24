"use client";

// La sesión en curso, en la barra lateral de escritorio (FLUJO §12): el tiempo, la tarea y pausar o
// reanudar sin salir de la pantalla. Sin sesión no ocupa sitio, y en `/foco` ya están los controles.
import { Pause, Play } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useToasts } from "../ui/toast";
import { clockText } from "./clock";
import { useFocus, useFocusProblem, useRemaining } from "./focus-provider";

export function FocusWidget() {
  const t = useTranslations("focus");
  const problemText = useFocusProblem();
  const { toast } = useToasts();
  const pathname = usePathname();
  const focus = useFocus();
  const left = useRemaining(focus?.state ?? null);
  const session = focus?.state?.session ?? null;
  if (focus === null || session === null || left === null || pathname === "/foco") {
    return null;
  }
  const paused = session.status === "paused";
  const change = async () => {
    if (focus.busy) return;
    const problem = await (paused ? focus.resume() : focus.pause());
    if (problem !== null) toast({ message: problemText(problem) });
  };
  return (
    <section
      aria-label={t("widget")}
      className={`flex items-center gap-2 rounded-surface p-2 ${
        session.kind === "focus"
          ? "bg-focus-soft text-on-focus-soft"
          : "bg-brand-soft text-on-brand-soft"
      }`}
    >
      <Link
        href="/foco"
        className="flex min-h-11 min-w-0 flex-1 flex-col justify-center rounded-control px-1"
      >
        <span className="flex items-baseline gap-2">
          <span className="font-semibold tabular-nums" data-user-content>
            {clockText(left)}
          </span>
          <span className="text-xs">
            {t(paused ? "paused" : session.kind === "focus" ? "inFocus" : "inBreak")}
          </span>
        </span>
        {session.task?.visible === true ? (
          <span className="truncate text-xs" dir="auto" data-user-content>
            {`${session.task.key} ${session.task.title}`}
          </span>
        ) : null}
      </Link>
      <button
        type="button"
        aria-label={t(paused ? "resume" : "pause")}
        title={t(paused ? "resume" : "pause")}
        aria-disabled={focus.busy}
        onClick={() => void change()}
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-control"
      >
        {paused ? (
          <Play aria-hidden="true" className="size-5" />
        ) : (
          <Pause aria-hidden="true" className="size-5" />
        )}
      </button>
    </section>
  );
}
