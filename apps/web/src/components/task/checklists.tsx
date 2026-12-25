"use client";

// Checklists de la tarea (PRD §7.2): marcar, añadir, reescribir y borrar ítems, y crear, renombrar
// y borrar la lista. Marcar se pinta al instante; borrar una lista con ítems pide confirmación.
import type { TaskDetail } from "@foco/core";
import { useMutation } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { useHydrated } from "../account/use-hydrated";
import { useTRPC } from "../api/trpc";
import { Button } from "../ui/button";
import { AddLine, EditableLine, smallIconButton } from "./line-form";
import type { Change, Save } from "./use-task";
import { SectionHeading } from "./section-heading";

type List = TaskDetail["checklists"][number];

function Checklist({
  taskId,
  list,
  write,
  save,
  change,
}: {
  taskId: string;
  list: List;
  write: boolean;
  save: Save;
  change: Change;
}) {
  const t = useTranslations("task");
  const hydrated = useHydrated();
  const trpc = useTRPC();
  const rename = useMutation(trpc.checklists.rename.mutationOptions());
  const remove = useMutation(trpc.checklists.delete.mutationOptions());
  const addItem = useMutation(trpc.checklists.addItem.mutationOptions());
  const updateItem = useMutation(trpc.checklists.updateItem.mutationOptions());
  const deleteItem = useMutation(trpc.checklists.deleteItem.mutationOptions());
  const [confirming, setConfirming] = useState(false);
  const section = useRef<HTMLElement>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (confirming) confirmButton.current?.focus();
  }, [confirming]);
  const { checklistId } = list;
  const done = list.items.filter((item) => item.done).length;

  const patchItems =
    (update: (items: List["items"]) => List["items"]) => (current: TaskDetail) => ({
      ...current,
      checklists: current.checklists.map((other) =>
        other.checklistId === checklistId ? { ...other, items: update(other.items) } : other,
      ),
    });

  function removeList() {
    // El botón pulsado desaparece con la lista: el foco pasa al bloque de checklists.
    section.current?.parentElement?.focus();
    change(
      (current) => ({
        ...current,
        checklists: current.checklists.filter((other) => other.checklistId !== checklistId),
      }),
      // Con los ítems que se ven: si ha llegado otro, no se borra.
      () =>
        remove.mutateAsync({
          taskId,
          checklistId,
          seenItems: list.items.map(({ itemId }) => itemId),
        }),
    );
  }

  return (
    <section ref={section} tabIndex={-1} aria-label={t("checklist", { name: list.name })}>
      <EditableLine
        value={list.name}
        label={t("checklistName")}
        editLabel={t("renameChecklist", { name: list.name })}
        invalid={t("titleInvalid")}
        enabled={write}
        onSave={(name) => save(() => rename.mutateAsync({ taskId, checklistId, name }))}
        actions={
          write ? (
            <button
              type="button"
              className={smallIconButton}
              aria-label={t("deleteChecklist", { name: list.name })}
              onClick={() => (list.items.length === 0 ? removeList() : setConfirming(true))}
            >
              <Trash2 aria-hidden="true" className="size-4" />
            </button>
          ) : null
        }
      >
        <SectionHeading nested className="flex min-h-11 items-center gap-2">
          <span className="min-w-0 wrap-anywhere" dir="auto" data-user-content>
            {list.name}
          </span>
          <span className="text-muted-foreground text-sm font-normal tabular-nums">
            {t("checklistCount", { done, total: list.items.length })}
          </span>
        </SectionHeading>
      </EditableLine>
      {confirming ? (
        <div className="border-border mb-2 flex flex-col gap-2 rounded-surface border p-3">
          <p className="text-sm">{t("deleteChecklistIntro", { count: list.items.length })}</p>
          <div className="flex flex-wrap gap-2">
            <Button ref={confirmButton} variant="destructive" onClick={removeList}>
              {t("delete")}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setConfirming(false);
                section.current?.focus();
              }}
            >
              {t("cancel")}
            </Button>
          </div>
        </div>
      ) : null}
      <ul className="flex flex-col">
        {list.items.map((item) => {
          const text = (
            <span
              dir="auto"
              data-user-content
              className={`min-w-0 wrap-anywhere ${item.done ? "text-muted-foreground line-through" : ""}`}
            >
              {item.text}
            </span>
          );
          return (
            <li key={item.itemId}>
              <EditableLine
                value={item.text}
                label={t("itemText")}
                editLabel={t("editItem", { text: item.text })}
                invalid={t("itemInvalid")}
                enabled={write}
                onSave={(next) =>
                  save(() => updateItem.mutateAsync({ taskId, itemId: item.itemId, text: next }))
                }
                actions={
                  write ? (
                    <button
                      type="button"
                      className={smallIconButton}
                      aria-label={t("deleteItem", { text: item.text })}
                      onClick={() => {
                        section.current?.focus();
                        change(
                          patchItems((items) =>
                            items.filter((other) => other.itemId !== item.itemId),
                          ),
                          () => deleteItem.mutateAsync({ taskId, itemId: item.itemId }),
                        );
                      }}
                    >
                      <Trash2 aria-hidden="true" className="size-4" />
                    </button>
                  ) : null
                }
              >
                <label className="flex min-h-11 items-center gap-3">
                  <input
                    type="checkbox"
                    className="size-5 shrink-0"
                    checked={item.done}
                    disabled={!write || !hydrated}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      change(
                        patchItems((items) =>
                          items.map((other) =>
                            other.itemId === item.itemId ? { ...other, done: checked } : other,
                          ),
                        ),
                        () =>
                          updateItem.mutateAsync({ taskId, itemId: item.itemId, done: checked }),
                      );
                    }}
                  />
                  {text}
                </label>
              </EditableLine>
            </li>
          );
        })}
      </ul>
      {write ? (
        <AddLine
          trigger={t("addItem")}
          triggerLabel={t("addItemTo", { name: list.name })}
          label={t("itemText")}
          invalid={t("itemInvalid")}
          keepOpen
          onSave={(text) => save(() => addItem.mutateAsync({ taskId, checklistId, text }))}
        />
      ) : null}
    </section>
  );
}

export function Checklists({
  task,
  save,
  change,
}: {
  task: TaskDetail;
  save: Save;
  change: Change;
}) {
  const t = useTranslations("task");
  const trpc = useTRPC();
  const create = useMutation(trpc.checklists.create.mutationOptions());
  const { taskId } = task;
  const { write } = task.allowed;
  if (!write && task.checklists.length === 0) return null;
  return (
    <section aria-label={t("checklists")} tabIndex={-1} className="flex flex-col gap-3">
      <SectionHeading>{t("checklists")}</SectionHeading>
      {task.checklists.map((list) => (
        <Checklist
          key={list.checklistId}
          taskId={taskId}
          list={list}
          write={write}
          save={save}
          change={change}
        />
      ))}
      {write ? (
        <AddLine
          trigger={t("addChecklist")}
          label={t("checklistName")}
          invalid={t("titleInvalid")}
          onSave={(name) => save(() => create.mutateAsync({ taskId, name }))}
        />
      ) : null}
    </section>
  );
}
