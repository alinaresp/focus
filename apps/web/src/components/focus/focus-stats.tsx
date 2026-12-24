"use client";

// `/foco/estadisticas` (FLUJO §12): tiempo de foco por día y por tarea, con filtros en la URL y
// exportación a CSV con esos mismos filtros.
import type { FocusStats } from "@foco/core";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useQueryStates } from "nuqs";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import { type FormEvent, useState } from "react";
import { FormMessage } from "../account/account-shell";
import { apiError } from "../api/errors";
import { useTRPC } from "../api/trpc";
import { formatDay } from "../board/format";
import { taskPath } from "../shell/paths";
import { Button } from "../ui/button";
import { TextField } from "../ui/text-field";
import { DayChart } from "./day-chart";
import { useDuration } from "./duration";
import { statsInput, statsParams } from "./stats-params";

type Problem = "range" | "tooLong" | "missing" | "failed";

function problemOf(error: unknown): Problem {
  const { code, reason } = apiError(error);
  if (reason === "range_invalid" || reason === "date_invalid") return "range";
  if (reason === "range_too_long") return "tooLong";
  return code === "NOT_FOUND" ? "missing" : "failed";
}

/** Con la marca de UTF-8: sin ella, Excel estropea las tildes. */
function download(filename: string, csv: string) {
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const cell = "border-border border-t px-3 py-2 text-left";

function TaskTable({ stats }: { stats: FocusStats }) {
  const t = useTranslations("focusStats");
  const duration = useDuration();
  return (
    <table className="w-full table-fixed text-sm">
      <thead>
        <tr>
          <th scope="col" className="px-3 py-2 text-left">
            {t("task")}
          </th>
          <th scope="col" className="w-28 px-3 py-2 text-left">
            {t("time")}
          </th>
          <th scope="col" className="w-24 px-3 py-2 text-left">
            {t("sessions")}
          </th>
        </tr>
      </thead>
      <tbody>
        {stats.tasks.map(({ task, ms, sessions }) => (
          <tr key={task === null ? "none" : task.visible ? task.taskId : "hidden"}>
            <td className={`${cell} wrap-anywhere`}>
              {task === null ? (
                t("noTask")
              ) : task.visible ? (
                <Link
                  href={taskPath(task.key)}
                  prefetch={false}
                  className="text-link inline-flex min-h-11 flex-wrap items-center gap-x-2 underline"
                >
                  <span className="font-mono text-xs" data-user-content>
                    {task.key}
                  </span>
                  <span dir="auto" data-user-content>
                    {task.title}
                  </span>
                </Link>
              ) : (
                t("hiddenTask")
              )}
            </td>
            <td className={`${cell} tabular-nums`}>{duration(ms)}</td>
            <td className={`${cell} tabular-nums`} data-user-content>
              {sessions}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function DayTable({ stats }: { stats: FocusStats }) {
  const t = useTranslations("focusStats");
  const duration = useDuration();
  return (
    <details>
      <summary className="text-link min-h-11 cursor-pointer content-center font-semibold">
        {t("asTable")}
      </summary>
      <table className="w-full text-sm">
        <thead>
          <tr>
            <th scope="col" className="px-3 py-2 text-left">
              {t("day")}
            </th>
            <th scope="col" className="px-3 py-2 text-left">
              {t("time")}
            </th>
          </tr>
        </thead>
        <tbody>
          {stats.days.map((day) => (
            <tr key={day.date}>
              <td className={cell} data-user-content>
                {formatDay(day.date, null)}
              </td>
              <td className={`${cell} tabular-nums`}>{duration(day.ms)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

type Workspaces = readonly { workspaceId: string; name: string }[];

export function FocusStatsView({ workspaces }: { workspaces: Workspaces }) {
  return (
    <NuqsAdapter>
      <Stats workspaces={workspaces} />
    </NuqsAdapter>
  );
}

function Stats({ workspaces }: { workspaces: Workspaces }) {
  const t = useTranslations("focusStats");
  const duration = useDuration();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [params, setParams] = useQueryStates(statsParams, { history: "push" });
  const input = statsInput(params);
  const { data, error, isPlaceholderData } = useQuery({
    ...trpc.focus.stats.queryOptions(input),
    placeholderData: keepPreviousData,
  });
  const [exporting, setExporting] = useState<"busy" | "failed" | null>(null);

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (name: string) => {
      const text = String(form.get(name) ?? "").trim();
      return text === "" ? null : text;
    };
    void setParams({
      desde: value("desde"),
      hasta: value("hasta"),
      workspace: value("workspace"),
      tarea: value("tarea"),
    });
  }

  async function exportCsv() {
    // Lo que se descarga es lo que se ve: mientras llega otro filtro, se espera.
    if (exporting === "busy" || isPlaceholderData) return;
    setExporting("busy");
    try {
      const { filename, csv } = await queryClient.fetchQuery({
        ...trpc.focus.export.queryOptions(input),
        staleTime: 0,
        gcTime: 0,
      });
      download(filename, csv);
      setExporting(null);
    } catch {
      setExporting("failed");
    }
  }

  const problem = error === null ? null : problemOf(error);
  return (
    <div className="flex flex-col gap-6">
      <form
        // Al volver atrás en el historial, los campos vuelven a lo que dice la URL.
        key={JSON.stringify(params)}
        method="post"
        noValidate
        onSubmit={apply}
        className="flex flex-wrap items-end gap-3"
      >
        <TextField
          id="foco-desde"
          name="desde"
          type="date"
          label={t("from")}
          defaultValue={params.desde ?? data?.from ?? ""}
        />
        <TextField
          id="foco-hasta"
          name="hasta"
          type="date"
          label={t("to")}
          defaultValue={params.hasta ?? data?.to ?? ""}
        />
        <div className="flex flex-col gap-1 pb-2">
          <label htmlFor="foco-workspace" className="text-sm font-semibold">
            {t("workspace")}
          </label>
          <select
            id="foco-workspace"
            name="workspace"
            defaultValue={params.workspace ?? ""}
            className="border-input bg-card min-h-12 rounded-control border px-3"
          >
            <option value="">{t("allWorkspaces")}</option>
            {workspaces.map((workspace) => (
              <option key={workspace.workspaceId} value={workspace.workspaceId} data-user-content>
                {workspace.name}
              </option>
            ))}
          </select>
        </div>
        <TextField
          id="foco-filtro-tarea"
          name="tarea"
          label={t("taskKey")}
          autoComplete="off"
          maxLength={64}
          defaultValue={params.tarea ?? ""}
        />
        <Button type="submit" variant="secondary" className="mb-2.5">
          {t("apply")}
        </Button>
      </form>

      {problem === null ? null : <FormMessage kind="error">{t(`problem.${problem}`)}</FormMessage>}
      {problem !== null ? null : data === undefined ? (
        <p className="text-muted-foreground min-h-96">{t("loading")}</p>
      ) : (
        <div className={`flex flex-col gap-6 ${isPlaceholderData ? "opacity-60" : ""}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xl font-semibold">
              {t("total", { time: duration(data.ms), sessions: data.sessions })}
            </p>
            <Button
              variant="secondary"
              aria-disabled={exporting === "busy" || isPlaceholderData}
              onClick={() => void exportCsv()}
            >
              <Download aria-hidden="true" className="size-5" />
              {t(exporting === "busy" ? "exporting" : "export")}
            </Button>
          </div>
          {exporting === "failed" ? (
            <FormMessage kind="error">{t("exportFailed")}</FormMessage>
          ) : null}
          <section
            aria-labelledby="foco-por-dia"
            className="border-border bg-card flex flex-col gap-3 rounded-surface border p-4"
          >
            <h2 id="foco-por-dia" className="text-base font-semibold">
              {t("byDay")}
            </h2>
            <DayChart days={data.days} label={t("chartLabel")} />
            <DayTable stats={data} />
          </section>
          <section
            aria-labelledby="foco-por-tarea"
            className="border-border bg-card flex flex-col gap-3 rounded-surface border p-4"
          >
            <h2 id="foco-por-tarea" className="text-base font-semibold">
              {t("byTask")}
            </h2>
            {data.tasks.length === 0 ? (
              <p className="text-muted-foreground">{t("empty")}</p>
            ) : (
              <TaskTable stats={data} />
            )}
          </section>
        </div>
      )}
    </div>
  );
}
