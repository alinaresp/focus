"use client";

// Vista de papelera (FLUJO §11): cada tarea con su clave, título, proyecto y cuándo se envió, la más
// reciente primero, y «Restaurar» donde lo permite `restore`, que decide `core`. Si algo lo impide
// aunque se pueda escribir (el padre también está aquí, o el proyecto se archivó), se dice.
import type { TrashedTask, TrashList } from "@foco/core";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { RotateCcw } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { FormMessage } from "../account/account-shell";
import { useTRPC } from "../api/trpc";
import { taskPath } from "../shell/paths";
import { reasonOf } from "../task/use-task";
import { Button } from "../ui/button";
import { useToasts } from "../ui/toast";

const REGION_ID = "papelera";
const linkId = (taskId: string) => `en-papelera-${taskId}`;

export function TrashView({ workspaceId, initial }: { workspaceId: string; initial: TrashList }) {
  const t = useTranslations("trash");
  const format = useFormatter();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToasts();
  const options = trpc.trash.list.infiniteQueryOptions(
    { workspaceId },
    {
      getNextPageParam: (page) => page.next,
      initialData: { pages: [initial], pageParams: [null] },
      // Se llena desde otras pantallas: al volver a esta, y a la ventana, se relee.
      refetchOnMount: "always",
      refetchOnWindowFocus: "always",
    },
  );
  const query = useInfiniteQuery(options);
  const { data, hasNextPage: more, isFetchingNextPage: loading } = query;
  // Cada página parte de la última fila de la anterior. Si entre medias se envió otra, una fila puede
  // llegar en dos.
  const tasks = [
    ...new Map(
      data.pages.flatMap((page) => page.tasks).map((task) => [task.taskId, task]),
    ).values(),
  ];
  const { timeZone } = data.pages[0] ?? initial;
  // Perdido el acceso, lo que ya se había leído tampoco se sigue mostrando.
  const denied = query.isError && reasonOf(query.error) === "gone";

  const restore = useMutation(trpc.tasks.restore.mutationOptions());
  const [restoring, setRestoring] = useState<ReadonlySet<string>>(new Set());
  // Cuando la fila se va, el foco pasa a la siguiente o, si no queda ninguna, a la región; y tras
  // «Ver más», a la primera de las nuevas.
  const next = useRef<{ gone: string; ids: string[] } | null>(null);
  const seen = useRef<number | null>(null);
  const showMore = async () => {
    if (loading) return;
    const { length } = tasks;
    seen.current = length;
    const result = await query.fetchNextPage();
    // Sin filas nuevas (falló, o ya no quedaban) no hay adónde llevar el foco.
    if (result.isError || !result.data?.pages.at(-1)?.tasks.length) seen.current = null;
  };
  const shown = tasks.map((task) => task.taskId).join();
  useEffect(() => {
    if (seen.current !== null) {
      const first = shown.split(",")[seen.current];
      if (first === undefined) return;
      seen.current = null;
      document.getElementById(linkId(first))?.focus();
      return;
    }
    if (next.current === null || document.getElementById(next.current.gone) !== null) return;
    const { ids } = next.current;
    next.current = null;
    const active = document.activeElement;
    if (active !== null && active !== document.body) return;
    const target = ids.map((id) => document.getElementById(id)).find((element) => element !== null);
    (target ?? document.getElementById(REGION_ID))?.focus();
  }, [shown]);

  async function putBack(task: TrashedTask) {
    if (restoring.has(task.taskId)) return;
    setRestoring((current) => new Set(current).add(task.taskId));
    const at = tasks.findIndex((other) => other.taskId === task.taskId);
    next.current = {
      gone: linkId(task.taskId),
      ids: [...tasks.slice(at + 1), ...tasks.slice(0, at).reverse()].map((other) =>
        linkId(other.taskId),
      ),
    };
    try {
      await restore.mutateAsync({ taskId: task.taskId });
      toast({ message: t("restored", { key: task.key }) });
    } catch (error) {
      // Con una razón de `core`, repetir lo mismo no sirve: la lista releída dice qué pasa.
      toast({
        message: t("restoreFailed", { key: task.key }),
        ...(reasonOf(error) === "failed"
          ? { action: { label: t("retry"), run: () => void putBack(task) } }
          : {}),
      });
    }
    await Promise.all([
      queryClient.invalidateQueries(trpc.trash.pathFilter()),
      queryClient.invalidateQueries(trpc.tasks.pathFilter()),
    ]);
    setRestoring((current) => new Set([...current].filter((id) => id !== task.taskId)));
  }

  if (denied) return <FormMessage kind="error">{t("gone")}</FormMessage>;
  return (
    <section
      id={REGION_ID}
      tabIndex={-1}
      aria-label={t("region")}
      className="flex max-w-3xl flex-col items-start gap-3 outline-offset-4"
    >
      {tasks.length === 0 ? (
        <p className="text-muted-foreground">{t("empty")}</p>
      ) : (
        <>
          <p className="text-muted-foreground text-sm">{t("intro")}</p>
          <ul className="flex w-full flex-col gap-2">
            {tasks.map((task) => (
              <li
                key={task.taskId}
                className="border-border bg-card flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-surface border p-3"
              >
                <div className="flex min-w-0 flex-1 basis-60 flex-col gap-1">
                  <p className="text-muted-foreground flex min-w-0 flex-wrap gap-x-2 text-xs">
                    <span className="font-mono tabular-nums" data-user-content>
                      {task.key}
                    </span>
                    {task.project === null ? null : (
                      <span className="max-w-full truncate" dir="auto" data-user-content>
                        {task.project}
                      </span>
                    )}
                  </p>
                  <Link
                    id={linkId(task.taskId)}
                    href={taskPath(task.key)}
                    prefetch={false}
                    dir="auto"
                    data-user-content
                    className="flex min-h-11 items-center font-semibold hover:underline"
                  >
                    <span className="line-clamp-3 min-w-0 wrap-anywhere [unicode-bidi:isolate]">
                      {task.title}
                    </span>
                  </Link>
                  <p className="text-muted-foreground flex flex-wrap gap-x-2 text-sm">
                    <span>
                      {t("sent", {
                        date: format.dateTime(new Date(task.trashedAt), {
                          dateStyle: "medium",
                          timeStyle: "short",
                          timeZone,
                        }),
                      })}
                    </span>
                    {task.subtasks === 0 ? null : (
                      <span>{t("withSubtasks", { count: task.subtasks })}</span>
                    )}
                  </p>
                  {task.restore === "parent_trashed" || task.restore === "project_archived" ? (
                    <p className="text-sm">
                      {t(task.restore === "parent_trashed" ? "parentTrashed" : "projectArchived")}
                    </p>
                  ) : null}
                </div>
                {task.restore === "yes" ? (
                  <Button
                    variant="secondary"
                    aria-label={t("restoreTask", { key: task.key })}
                    aria-disabled={restoring.has(task.taskId)}
                    onClick={() => void putBack(task)}
                  >
                    <RotateCcw aria-hidden="true" className="size-5" />
                    {t("restore")}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      )}
      {query.isFetchNextPageError ? (
        <FormMessage kind="error">{t("moreFailed")}</FormMessage>
      ) : null}
      {more ? (
        <Button variant="secondary" aria-disabled={loading} onClick={() => void showMore()}>
          {t(loading ? "loading" : "showMore")}
        </Button>
      ) : null}
    </section>
  );
}
