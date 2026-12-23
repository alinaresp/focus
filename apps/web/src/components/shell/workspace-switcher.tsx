"use client";

// Selector de workspace de la barra lateral (DESIGN-SYSTEM §5): un botón con el actual que despliega
// los demás. Elegir uno lo hace el activo de la sesión (`session.setActive`, D38) y lleva a su
// inicio: Mis tareas, o Compartido conmigo si allí es guest.
import type { WorkspaceStructure } from "@foco/core";
import { useMutation } from "@tanstack/react-query";
import { Check, ChevronsUpDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useId, useState } from "react";
import { useEscape } from "./use-escape";
import { waitForActivation } from "../api/activate-workspace";
import { useTRPC } from "../api/trpc";

export interface WorkspaceOption {
  workspaceId: string;
  name: string;
  key: string;
  slug: string;
  role: WorkspaceStructure["role"];
}

export function WorkspaceSwitcher({
  current,
  workspaces,
  compact = false,
}: {
  current: WorkspaceOption;
  workspaces: readonly WorkspaceOption[];
  /** En la barra de iconos: solo la clave, con el nombre como nombre accesible y tooltip. */
  compact?: boolean;
}) {
  const t = useTranslations("shell");
  const trpc = useTRPC();
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const setActive = useMutation(trpc.session.setActive.mutationOptions());
  useEscape(
    open,
    useCallback(() => setOpen(false), []),
  );

  async function choose(option: WorkspaceOption) {
    if (choosing) return;
    setChoosing(true);
    setOpen(false);
    // Una activación en curso (abrir un tablero de otro workspace) no puede pisar esta elección.
    await waitForActivation();
    if (option.workspaceId !== current.workspaceId) {
      // Si falla, el inicio decide con el activo que haya.
      await setActive.mutateAsync({ workspaceId: option.workspaceId }).catch(() => undefined);
    }
    window.location.assign(option.role === "guest" ? "/compartido" : "/me");
  }

  // Compacto, el nombre accesible empieza por la clave que se ve (WCAG 2.5.3).
  const label = compact
    ? t("switchWorkspaceKey", { key: current.key, name: current.name })
    : t("switchWorkspace", { name: current.name });
  return (
    <div className="relative">
      <button
        type="button"
        aria-label={label}
        title={compact ? label : undefined}
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen(!open)}
        className={
          compact
            ? "bg-brand-soft text-on-brand-soft inline-flex size-11 items-center justify-center rounded-control font-mono text-xs font-bold"
            : "flex min-h-11 w-full items-center gap-2 rounded-control border border-border px-3 text-left font-semibold hover:bg-muted"
        }
      >
        {compact ? (
          <span data-user-content>{current.key}</span>
        ) : (
          <>
            <span className="min-w-0 flex-1 truncate" data-user-content>
              {current.name}
            </span>
            <ChevronsUpDown aria-hidden="true" className="size-4 shrink-0" />
          </>
        )}
      </button>
      <div
        id={listId}
        hidden={!open}
        className={`${compact ? "absolute top-0 left-14 w-64" : "mt-1"} appear bg-card z-30 rounded-control border border-border p-1`}
      >
        <p className="text-muted-foreground px-2 py-1 text-sm font-semibold">{t("workspaces")}</p>
        <ul>
          {workspaces.map((option) => {
            const isCurrent = option.workspaceId === current.workspaceId;
            return (
              <li key={option.workspaceId}>
                <button
                  type="button"
                  aria-current={isCurrent ? "true" : undefined}
                  disabled={choosing}
                  onClick={() => void choose(option)}
                  className="flex min-h-11 w-full items-center gap-2 rounded-control px-2 text-left text-sm hover:bg-muted"
                >
                  <span
                    className="text-muted-foreground w-12 shrink-0 font-mono text-xs"
                    data-user-content
                  >
                    {option.key}
                  </span>
                  <span className="min-w-0 flex-1 truncate" data-user-content>
                    {option.name}
                  </span>
                  {isCurrent ? <Check aria-hidden="true" className="size-4 shrink-0" /> : null}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
