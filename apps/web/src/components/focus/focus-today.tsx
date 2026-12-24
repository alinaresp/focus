"use client";

// «Foco de hoy», el último grupo de Mis tareas (FLUJO §6): las tareas de este workspace a las que la
// cuenta dedicó tiempo hoy, asignadas o no. Vacío, no aparece.
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useTRPC } from "../api/trpc";
import { taskPath } from "../shell/paths";
import { useDuration } from "./duration";

export function FocusToday({ workspaceId }: { workspaceId: string }) {
  const t = useTranslations("focus");
  const duration = useDuration();
  const trpc = useTRPC();
  const { data } = useQuery({
    ...trpc.focus.stats.queryOptions({ workspaceId, days: 1 }),
    // Al volver a la pestaña puede ser ya otro día.
    refetchOnWindowFocus: true,
  });
  const rows = (data?.tasks ?? []).flatMap(({ task, ms }) =>
    task?.visible === true ? [{ ...task, ms }] : [],
  );
  if (rows.length === 0) return null;
  return (
    <section aria-label={t("today")} className="appear flex flex-col gap-2">
      <h2 className="text-base font-semibold">{t("today")}</h2>
      <ul className="border-border bg-card divide-border divide-y rounded-surface border">
        {rows.map((row) => (
          <li key={row.taskId}>
            <Link
              href={taskPath(row.key)}
              prefetch={false}
              className="hover:bg-muted flex min-h-12 items-center gap-3 px-3 py-2"
            >
              <span className="text-muted-foreground font-mono text-xs" data-user-content>
                {row.key}
              </span>
              <span className="min-w-0 flex-1 truncate" dir="auto" data-user-content>
                {row.title}
              </span>
              <span className="text-sm tabular-nums">{duration(row.ms)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
