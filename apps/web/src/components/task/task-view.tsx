"use client";

// La tarea (FLUJO §9): título, columna, prioridad, asignados, fechas, tags, descripción, checklists
// y subtareas. Es la misma en el panel sobre el tablero y en la página `/t/<clave>`. Qué se puede
// tocar sale de `allowed`, que decide `core`; quien solo lee ve los mismos datos sin controles.
import type { TaskDetail, TaskPerson } from "@foco/core";
import { taskChannel } from "@foco/core/realtime-protocol";
import { useMutation } from "@tanstack/react-query";
import { ChevronRight, Copy, Link2 } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { FormMessage } from "../account/account-shell";
import { useHydrated } from "../account/use-hydrated";
import { useTRPC } from "../api/trpc";
import { CategoryIcon } from "../board/category-icon";
import { useDuration } from "../focus/duration";
import { FocusOnTask } from "../focus/focus-on-task";
import { Presence } from "../realtime/presence";
import { Avatar } from "../settings/avatar";
import { boardPath, projectPath, taskPath } from "../shell/paths";
import { Button } from "../ui/button";
import { CheckPicker } from "./check-picker";
import { Checklists } from "./checklists";
import { Description } from "./description";
import { AddLine, EditableLine } from "./line-form";
import { useProblemText } from "./problems";
import { ScheduleForm, ScheduleText } from "./schedule-form";
import { UnsavedNotice } from "./unsaved";
import { TaskActions } from "./task-actions";
import { useTask } from "./use-task";
import { SectionHeading, TaskHeadingProvider } from "./section-heading";

const PRIORITIES = ["none", "low", "medium", "high", "urgent"] as const;
const NOTHING: TaskDetail["allowed"] = {
  write: false,
  addSubtask: false,
  createTags: false,
  transfer: false,
  restore: false,
};
type Priority = (typeof PRIORITIES)[number];
const isPriority = (value: string): value is Priority =>
  (PRIORITIES as readonly string[]).includes(value);

const selectClass = "border-input bg-card min-h-12 w-full rounded-control border px-3";
const inlineLink = "text-link inline-flex min-h-11 min-w-11 items-center underline wrap-anywhere";

/** Copia la clave o el enlace, y lo dice. */
function CopyButtons({ taskKey }: { taskKey: string }) {
  const t = useTranslations("task");
  const [status, setStatus] = useState<"keyCopied" | "linkCopied" | "copyFailed" | null>(null);
  async function copy(text: string, done: "keyCopied" | "linkCopied") {
    setStatus(null);
    try {
      await navigator.clipboard.writeText(text);
      setStatus(done);
    } catch {
      setStatus("copyFailed");
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-x-1">
      <button
        type="button"
        aria-label={t("copyKey", { key: taskKey })}
        onClick={() => void copy(taskKey, "keyCopied")}
        className="text-muted-foreground hover:bg-muted -ml-2 inline-flex min-h-11 items-center gap-2 rounded-control px-2 font-mono text-xs tabular-nums"
      >
        <span data-user-content>{taskKey}</span>
        <Copy aria-hidden="true" className="size-4" />
      </button>
      <button
        type="button"
        onClick={() => void copy(`${window.location.origin}${taskPath(taskKey)}`, "linkCopied")}
        className="text-link hover:bg-muted inline-flex min-h-11 items-center gap-2 rounded-control px-2 text-sm font-semibold"
      >
        <Link2 aria-hidden="true" className="size-4" />
        {t("copyLink")}
      </button>
      <output className="text-muted-foreground text-sm">
        {status === null ? null : t(status)}
      </output>
    </div>
  );
}

function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {htmlFor === undefined ? (
        <p className="text-sm font-semibold">{label}</p>
      ) : (
        <label htmlFor={htmlFor} className="text-sm font-semibold">
          {label}
        </label>
      )}
      {children}
    </div>
  );
}

export function TaskView({
  initial,
  heading: Heading,
  onTrashed,
}: {
  initial: TaskDetail;
  /** `h1` en su página; `h2` en el panel, dentro de la página del tablero. */
  heading: "h1" | "h2";
  /** Tras enviarla a la papelera. */
  onTrashed?: () => void;
}) {
  const t = useTranslations("task");
  const tBoard = useTranslations("board");
  const duration = useDuration();
  const hydrated = useHydrated();
  const problemText = useProblemText();
  const trpc = useTRPC();
  const id = useId();
  const { task: loaded, gone, problem, clearProblem, report, save, change } = useTask(initial);
  const [trashing, setTrashing] = useState(false);
  const task = useMemo(
    () => (trashing ? { ...loaded, allowed: NOTHING } : loaded),
    [loaded, trashing],
  );
  const update = useMutation(trpc.tasks.update.mutationOptions());
  const move = useMutation(trpc.tasks.move.mutationOptions());
  const setAssignees = useMutation(trpc.tasks.setAssignees.mutationOptions());
  const addTag = useMutation(trpc.tasks.addTag.mutationOptions());
  const removeTag = useMutation(trpc.tasks.removeTag.mutationOptions());
  const createTag = useMutation(trpc.tags.create.mutationOptions());
  const renameTag = useMutation(trpc.tags.rename.mutationOptions());
  const createTask = useMutation(trpc.tasks.create.mutationOptions());
  const restore = useMutation(trpc.tasks.restore.mutationOptions());

  // Al ir a la papelera y volver cambian los controles: si el foco estaba en uno que ya no está,
  // pasa al aviso, o a la cabecera de la tarea si ya no hay aviso.
  const notice = useRef<HTMLDivElement>(null);
  const header = useRef<HTMLDivElement>(null);
  const wasTrashed = useRef(task.trashed);
  useEffect(() => {
    if (wasTrashed.current === task.trashed) return;
    wasTrashed.current = task.trashed;
    const active = document.activeElement;
    if (active === null || active === document.body) (notice.current ?? header.current)?.focus();
  }, [task.trashed]);

  const inPanel = Heading === "h2";
  const { taskId, options, place } = task;
  const { write } = task.allowed;
  // Quien sigue asignado sin poder ya leer la tarea aparece también, para poder quitarlo.
  const people = useMemo(() => {
    const byId = new Map<string, TaskPerson>(options.people.map((p) => [p.userId, p]));
    for (const person of task.assignees) byId.set(person.userId, person);
    return byId;
  }, [options.people, task.assignees]);

  if (gone) return <FormMessage kind="error">{problemText("gone")}</FormMessage>;

  function toggleAssignee(userId: string, on: boolean) {
    const person = people.get(userId);
    if (person === undefined) return;
    const toggled = (list: TaskPerson[]) => {
      const rest = list.filter((other) => other.userId !== userId);
      return on ? [...rest, person] : rest;
    };
    change(
      (current) => ({ ...current, assignees: toggled(current.assignees) }),
      () =>
        setAssignees.mutateAsync({
          taskId,
          add: on ? [userId] : [],
          remove: on ? [] : [userId],
        }),
    );
  }

  function toggleTag(tagId: string, on: boolean) {
    const tag = [...task.tags, ...options.tags].find((other) => other.tagId === tagId);
    if (tag === undefined) return;
    change(
      (current) => {
        const rest = current.tags.filter((other) => other.tagId !== tagId);
        return { ...current, tags: on ? [...rest, tag] : rest };
      },
      () => (on ? addTag : removeTag).mutateAsync({ taskId, tagId }),
    );
  }

  const priority = isPriority(task.priority) ? task.priority : "none";
  const priorityName = (value: Priority) =>
    value === "none" ? t("noPriority") : tBoard(`priority.${value}`);
  const due =
    task.dueGroup === "overdue" || task.dueGroup === "today"
      ? tBoard(`due.${task.dueGroup}`)
      : null;

  return (
    <TaskHeadingProvider value={Heading}>
      <article className="flex flex-col gap-5">
        <UnsavedNotice />
        <div ref={header} tabIndex={-1} className="flex flex-col gap-1 outline-offset-4">
          {inPanel ? null : (
            <div className="flex items-center justify-between gap-2">
              {place === null ? (
                <span />
              ) : (
                <nav
                  aria-label={t("breadcrumb")}
                  className="flex min-w-0 flex-wrap items-center gap-x-2 text-sm"
                >
                  <Link
                    href={projectPath(task.workspace.slug, place.project.slug)}
                    prefetch={false}
                    className={inlineLink}
                  >
                    <span data-user-content>{place.project.name}</span>
                  </Link>
                  <ChevronRight aria-hidden="true" className="text-muted-foreground size-4" />
                  <Link
                    href={boardPath(task.workspace.slug, place.project.slug, place.board.slug)}
                    prefetch={false}
                    className={inlineLink}
                  >
                    <span data-user-content>{place.board.name}</span>
                  </Link>
                </nav>
              )}
              <Presence channel={taskChannel(taskId)} />
            </div>
          )}
          <div className="flex items-start justify-between gap-2">
            <CopyButtons taskKey={task.key} />
            <TaskActions
              task={task}
              save={save}
              onProblem={report}
              onTrashing={setTrashing}
              onTrashed={onTrashed}
            />
          </div>
          {task.parent === null ? null : task.parent === "hidden" ? (
            <p className="text-muted-foreground text-sm">{t("isSubtask")}</p>
          ) : (
            <p className="flex flex-wrap items-center gap-x-2 text-sm">
              <span className="text-muted-foreground">{t("subtaskOf")}</span>
              <Link
                href={taskPath(task.parent.key)}
                prefetch={false}
                replace={inPanel}
                scroll={!inPanel}
                className={inlineLink}
              >
                <span dir="auto" data-user-content>
                  {task.parent.title}
                </span>
              </Link>
            </p>
          )}
          <EditableLine
            value={task.title}
            label={t("titleLabel")}
            editLabel={t("editTitle")}
            invalid={t("titleInvalid")}
            enabled={write}
            onSave={(title) => save(() => update.mutateAsync({ taskId, changes: { title } }))}
          >
            <Heading
              dir="auto"
              data-user-content
              className="py-1 text-2xl font-semibold wrap-anywhere [unicode-bidi:isolate]"
            >
              {task.title}
            </Heading>
          </EditableLine>
          {task.trashed || trashing ? null : (
            <FocusOnTask taskId={taskId} archived={task.archived} />
          )}
        </div>

        {task.trashed ? (
          <div ref={notice} tabIndex={-1} className="flex flex-col items-start gap-2">
            <FormMessage kind="info">{t("trashed")}</FormMessage>
            {task.allowed.restore ? (
              <Button
                variant="secondary"
                aria-disabled={restore.isPending}
                onClick={() => {
                  if (restore.isPending) return;
                  void save(() => restore.mutateAsync({ taskId })).then((reason) => {
                    if (reason !== null) report(reason);
                  });
                }}
              >
                {t("restore")}
              </Button>
            ) : null}
          </div>
        ) : null}
        {task.archived ? <FormMessage kind="info">{t("archived")}</FormMessage> : null}
        {problem === null ? null : (
          <div className="sticky top-2 z-10 flex flex-col items-start gap-1">
            <FormMessage kind="error">{problemText(problem)}</FormMessage>
            <Button variant="secondary" onClick={clearProblem}>
              {t("dismiss")}
            </Button>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          {write ? (
            <Field label={t("column")} htmlFor={`${id}-columna`}>
              <select
                id={`${id}-columna`}
                disabled={!hydrated}
                className={selectClass}
                value={task.column?.columnId ?? ""}
                onChange={(event) => {
                  const column = options.columns.find((c) => c.columnId === event.target.value);
                  if (column === undefined) return;
                  change(
                    (current) => ({ ...current, column }),
                    () => move.mutateAsync({ taskId, columnId: column.columnId }),
                  );
                }}
              >
                {options.columns.map((column) => (
                  <option key={column.columnId} value={column.columnId} data-user-content>
                    {column.name}
                  </option>
                ))}
              </select>
            </Field>
          ) : task.column === null ? null : (
            <Field label={t("column")}>
              <p className="flex items-center gap-2">
                <CategoryIcon category={task.column.category} />
                <span dir="auto" data-user-content>
                  {task.column.name}
                </span>
              </p>
            </Field>
          )}
          {write ? (
            <Field label={t("priority")} htmlFor={`${id}-prioridad`}>
              <select
                id={`${id}-prioridad`}
                disabled={!hydrated}
                className={selectClass}
                value={priority}
                onChange={(event) => {
                  const next = event.target.value;
                  if (!isPriority(next)) return;
                  change(
                    (current) => ({ ...current, priority: next }),
                    () => update.mutateAsync({ taskId, changes: { priority: next } }),
                  );
                }}
              >
                {PRIORITIES.map((value) => (
                  <option key={value} value={value}>
                    {priorityName(value)}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <Field label={t("priority")}>
              <p>{priorityName(priority)}</p>
            </Field>
          )}
        </div>

        <section aria-label={t("assignees")} className="flex flex-col gap-1">
          <SectionHeading>{t("assignees")}</SectionHeading>
          {task.assignees.length === 0 ? (
            <p className="text-muted-foreground text-sm">{t("noAssignees")}</p>
          ) : (
            <ul className="flex flex-wrap gap-x-4 gap-y-2">
              {task.assignees.map((person) => (
                <li key={person.userId} className="flex items-center gap-2 text-sm">
                  <Avatar name={person.name} image={person.image} size="small" />
                  <span dir="auto" className="wrap-anywhere" data-user-content>
                    {person.name}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {write ? (
            <CheckPicker
              trigger={t("changeAssignees")}
              legend={t("assignees")}
              empty={t("noAssignees")}
              options={[...people.values()].map((person) => ({
                id: person.userId,
                name: person.name,
                hint: `@${person.handle}`,
              }))}
              selected={new Set(task.assignees.map((person) => person.userId))}
              onToggle={toggleAssignee}
            />
          ) : null}
        </section>

        <section aria-label={t("schedule")} className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <SectionHeading>{t("schedule")}</SectionHeading>
            {due === null ? null : (
              <span
                className={`rounded-control px-2 py-1 text-xs ${
                  task.dueGroup === "overdue"
                    ? "bg-destructive-soft text-on-destructive-soft"
                    : "bg-warning-soft text-on-warning-soft"
                }`}
              >
                {due}
              </span>
            )}
          </div>
          {write ? (
            <ScheduleForm
              task={task}
              save={save}
              send={(changes) => update.mutateAsync({ taskId, changes })}
            />
          ) : (
            <ScheduleText task={task} />
          )}
          {task.dedicatedMs === 0 ? null : (
            <p className="text-sm">{t("dedicated", { time: duration(task.dedicatedMs) })}</p>
          )}
        </section>

        <section aria-label={t("tags")} className="flex flex-col gap-1">
          <SectionHeading>{t("tags")}</SectionHeading>
          {task.tags.length === 0 ? (
            <p className="text-muted-foreground text-sm">{t("noTags")}</p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {task.tags.map((tag) => (
                <li
                  key={tag.tagId}
                  dir="auto"
                  data-user-content
                  className="bg-muted rounded-control px-2 py-1 text-sm wrap-anywhere"
                >
                  {tag.name}
                </li>
              ))}
            </ul>
          )}
          {write ? (
            <CheckPicker
              trigger={t("changeTags")}
              legend={t("tags")}
              empty={t("noTagsYet")}
              options={options.tags.map((tag) => ({ id: tag.tagId, name: tag.name }))}
              selected={new Set(task.tags.map((tag) => tag.tagId))}
              onToggle={toggleTag}
              {...(task.allowed.createTags
                ? {
                    rename: {
                      label: t("tagName"),
                      editLabel: (name: string) => t("renameTag", { name }),
                      invalid: t("tagInvalid"),
                      onSave: (tagId: string, name: string) =>
                        save(() => renameTag.mutateAsync({ tagId, name })),
                    },
                  }
                : {})}
            >
              {task.allowed.createTags ? (
                <AddLine
                  trigger={t("newTag")}
                  label={t("tagName")}
                  invalid={t("tagInvalid")}
                  onSave={(name) =>
                    save(async () => {
                      const { tagId } = await createTag.mutateAsync({
                        workspaceId: task.workspace.workspaceId,
                        name,
                      });
                      await addTag.mutateAsync({ taskId, tagId });
                    })
                  }
                />
              ) : null}
            </CheckPicker>
          ) : null}
        </section>

        <Description
          value={task.descriptionMd}
          enabled={write}
          onSave={(descriptionMd, from) =>
            save(() =>
              update.mutateAsync({
                taskId,
                changes: { descriptionMd },
                expected: { descriptionMd: from },
              }),
            )
          }
        />

        <Checklists task={task} save={save} change={change} />

        {task.parent !== null || (task.subtasks.length === 0 && !task.allowed.addSubtask) ? null : (
          <section aria-label={t("subtasks")} className="flex flex-col gap-1">
            <SectionHeading>{t("subtasks")}</SectionHeading>
            <ul className="flex flex-col">
              {task.subtasks.map((subtask) => (
                <li
                  key={subtask.key}
                  className="flex flex-wrap items-center justify-between gap-x-3 text-sm"
                >
                  <Link
                    href={taskPath(subtask.key)}
                    prefetch={false}
                    replace={inPanel}
                    scroll={!inPanel}
                    className={inlineLink}
                  >
                    <span dir="auto" data-user-content>
                      {subtask.title}
                    </span>
                  </Link>
                  {subtask.column === null ? null : (
                    <span className="text-muted-foreground flex items-center gap-2">
                      <CategoryIcon category={subtask.column.category} />
                      <span dir="auto" data-user-content>
                        {subtask.column.name}
                      </span>
                    </span>
                  )}
                </li>
              ))}
            </ul>
            {task.allowed.addSubtask && place !== null ? (
              <AddLine
                trigger={t("addSubtask")}
                label={t("subtaskTitle")}
                invalid={t("titleInvalid")}
                keepOpen
                onSave={(title) =>
                  save(() =>
                    createTask.mutateAsync({
                      boardId: place.board.boardId,
                      parentId: taskId,
                      title,
                    }),
                  )
                }
              />
            ) : null}
          </section>
        )}
      </article>
    </TaskHeadingProvider>
  );
}
