"use client";

// Árbol Proyecto → Carpeta → Tablero de la barra lateral (DESIGN-SYSTEM §5, FLUJO §7). Navegable
// por teclado como navegación con desplegables: cada nodo es un enlace o un botón que pliega y
// despliega (`aria-expanded`), y sus acciones salen de un botón `⋯` con nombre propio. Qué acciones
// aparecen lo decide `allowed`, que viene de `core` (can.member-creates-structure-not-manages);
// cada una vuelve a comprobarse en su caso de uso. Los nombres son datos: se pintan como texto.
import type { BoardNode, FolderNode, ProjectNode, WorkspaceStructure } from "@foco/core";
import { useMutation } from "@tanstack/react-query";
import { ChevronRight, Folder, LayoutDashboard, MoreHorizontal, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { boardPath, projectPath } from "./paths";
import { useEscape } from "./use-escape";
import { FormMessage } from "../account/account-shell";
import { apiError } from "../api/errors";
import { useTRPC } from "../api/trpc";
import { Button } from "../ui/button";
import { TextField } from "../ui/text-field";
import { useFocusReturn } from "../ui/use-focus-return";

type Target =
  | { kind: "project"; id: string; name: string; archived: boolean }
  | { kind: "folder"; id: string; name: string; projectSlug: string }
  | {
      kind: "board";
      id: string;
      name: string;
      projectSlug: string;
      slug: string;
      folderId: string | null;
    };

type Mode =
  | { kind: "create-project" }
  | { kind: "create-folder"; projectId: string }
  | { kind: "create-board"; projectId: string; projectSlug: string; folderId: string | null }
  | { kind: "rename"; target: Target }
  | { kind: "move"; target: Extract<Target, { kind: "board" }>; folders: readonly FolderNode[] }
  | { kind: "confirm"; target: Target; action: "archive" | "unarchive" | "delete" };

/** Dónde se pinta el formulario de un modo: tras la fila de su nodo. */
function anchorOf(mode: Mode): string {
  switch (mode.kind) {
    case "create-project":
      return "root";
    case "create-folder":
      return mode.projectId;
    case "create-board":
      return mode.folderId ?? mode.projectId;
    case "rename":
    case "move":
    case "confirm":
      return mode.target.id;
  }
}

const REASONS: Record<string, string> = {
  name_invalid: "nameInvalid",
  folder_not_empty: "folderNotEmpty",
  board_not_empty: "boardNotEmpty",
  project_archived: "projectArchived",
};

const rowClass = "flex items-center gap-1 rounded-control";
const linkClass =
  "flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-control px-2 text-sm hover:bg-muted " +
  "aria-[current=page]:bg-brand-soft aria-[current=page]:font-semibold";
const iconButtonClass =
  "inline-flex size-11 shrink-0 items-center justify-center rounded-control text-muted-foreground " +
  "hover:bg-muted hover:text-foreground";

export function ProjectTree({ structure }: { structure: WorkspaceStructure }) {
  const t = useTranslations("shell");
  const trpc = useTRPC();
  const router = useRouter();
  const pathname = usePathname();
  const prefix = useId();
  const slug = structure.slug;
  const { create, manage } = structure.allowed;

  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [menu, setMenu] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [folder, setFolder] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const folderField = useRef<HTMLSelectElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const focus = useFocusReturn(structure);
  /** El formulario abierto ahora: el de una petición que tarda puede ser ya otro. */
  const shown = useRef(mode);
  useEffect(() => {
    shown.current = mode;
  }, [mode]);
  // Al abrir un formulario, el foco va a su campo; en una confirmación, a «Cancelar».
  useEffect(() => {
    if (mode === null) return;
    if (mode.kind === "move") folderField.current?.focus();
    else if (mode.kind === "confirm") cancelButton.current?.focus();
    else field.current?.focus();
  }, [mode]);
  // Escape cierra el desplegable de acciones y devuelve el foco a su botón.
  useEscape(
    menu !== null,
    useCallback(() => {
      if (menu !== null) document.getElementById(`${prefix}-acciones-${menu}`)?.focus();
      setMenu(null);
    }, [menu, prefix]),
  );

  const mutations = {
    createProject: useMutation(trpc.projects.create.mutationOptions()),
    renameProject: useMutation(trpc.projects.rename.mutationOptions()),
    archiveProject: useMutation(trpc.projects.archive.mutationOptions()),
    unarchiveProject: useMutation(trpc.projects.unarchive.mutationOptions()),
    createFolder: useMutation(trpc.folders.create.mutationOptions()),
    renameFolder: useMutation(trpc.folders.rename.mutationOptions()),
    deleteFolder: useMutation(trpc.folders.delete.mutationOptions()),
    createBoard: useMutation(trpc.boards.create.mutationOptions()),
    renameBoard: useMutation(trpc.boards.rename.mutationOptions()),
    moveBoard: useMutation(trpc.boards.move.mutationOptions()),
    deleteBoard: useMutation(trpc.boards.delete.mutationOptions()),
  };
  const busy = Object.values(mutations).some((mutation) => mutation.isPending);

  const idOf = (key: string, part: string) => `${prefix}-${part}-${key}`;
  const headingId = idOf("root", "titulo");

  function start(next: Mode, initialName = "") {
    setMenu(null);
    setMode(next);
    setName(initialName);
    if (next.kind === "move") setFolder(next.target.folderId ?? "");
    setProblem(null);
  }

  /** El botón que abrió el formulario: «Nuevo proyecto» o el `⋯` de su nodo. */
  const triggerOf = (from: Mode) =>
    from.kind === "create-project" ? idOf("root", "nuevo") : idOf(anchorOf(from), "acciones");

  function cancel() {
    if (mode !== null) focus.cancelled(triggerOf(mode));
    setMode(null);
    setProblem(null);
  }

  function toggle(key: string) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  async function run(action: () => Promise<string | null>) {
    setProblem(null);
    try {
      const destination = await action();
      // Si entretanto se canceló, lo que haya abierto ahora no es suyo: ni se cierra ni se va.
      if (shown.current === mode) {
        // Su nodo puede irse o cambiar de sitio al releer la estructura: entonces, el título.
        if (mode !== null) focus.done(triggerOf(mode), headingId);
        setMode(null);
        if (destination !== null) router.push(destination);
      }
      router.refresh();
    } catch (error) {
      if (shown.current !== mode) return;
      const reason = apiError(error).reason;
      setProblem(reason !== undefined && reason in REASONS ? REASONS[reason]! : "failed");
    }
  }

  function submitName(event: FormEvent) {
    event.preventDefault();
    if (mode === null) return;
    void run(async () => {
      switch (mode.kind) {
        case "create-project": {
          const made = await mutations.createProject.mutateAsync({
            workspaceId: structure.workspaceId,
            name,
          });
          return projectPath(slug, made.slug);
        }
        case "create-folder":
          await mutations.createFolder.mutateAsync({ projectId: mode.projectId, name });
          return null;
        case "create-board": {
          const made = await mutations.createBoard.mutateAsync({
            projectId: mode.projectId,
            folderId: mode.folderId,
            name,
          });
          return boardPath(slug, mode.projectSlug, made.slug);
        }
        case "rename": {
          const { target } = mode;
          if (target.kind === "project") {
            await mutations.renameProject.mutateAsync({ projectId: target.id, name });
          } else if (target.kind === "folder") {
            await mutations.renameFolder.mutateAsync({ folderId: target.id, name });
          } else {
            await mutations.renameBoard.mutateAsync({ boardId: target.id, name });
          }
          return null;
        }
        case "move":
          await mutations.moveBoard.mutateAsync({
            boardId: mode.target.id,
            folderId: folder === "" ? null : folder,
          });
          // Que se vea adónde ha ido.
          setCollapsed((current) => new Set([...current].filter((key) => key !== folder)));
          return null;
        case "confirm":
          return null;
      }
    });
  }

  function confirm() {
    if (mode?.kind !== "confirm") return;
    const { target, action } = mode;
    void run(async () => {
      if (target.kind === "project") {
        if (action === "archive")
          await mutations.archiveProject.mutateAsync({ projectId: target.id });
        else await mutations.unarchiveProject.mutateAsync({ projectId: target.id });
        return null;
      }
      if (target.kind === "folder") {
        await mutations.deleteFolder.mutateAsync({ folderId: target.id });
        return null;
      }
      await mutations.deleteBoard.mutateAsync({ boardId: target.id });
      // Borrado el tablero abierto, se vuelve a su proyecto.
      const open = pathname === boardPath(slug, target.projectSlug, target.slug);
      return open ? projectPath(slug, target.projectSlug) : null;
    });
  }

  /** Formulario o confirmación del modo actual, si se ancla en `key`. */
  function formAt(key: string): ReactNode {
    if (mode === null || anchorOf(mode) !== key) return null;
    const errorText = problem === null ? undefined : t(problem as "failed");
    if (mode.kind === "confirm") {
      const { target, action } = mode;
      const text =
        action === "archive"
          ? t("confirmArchive", { name: target.name })
          : action === "unarchive"
            ? null
            : target.kind === "folder"
              ? t("confirmDeleteFolder", { name: target.name })
              : t("confirmDeleteBoard", { name: target.name });
      const label =
        action === "archive" ? t("archive") : action === "unarchive" ? t("unarchive") : t("delete");
      return (
        <div className="flex flex-col gap-2 py-2 pl-2">
          {text === null ? null : (
            <p id={idOf(key, "aviso")} className="text-sm">
              {text}
            </p>
          )}
          {errorText === undefined ? null : <FormMessage kind="error">{errorText}</FormMessage>}
          <div className="flex flex-wrap gap-2">
            <Button
              variant={action === "delete" ? "destructive" : "primary"}
              onClick={confirm}
              disabled={busy}
            >
              {busy ? t("working") : label}
            </Button>
            <Button
              ref={cancelButton}
              variant="ghost"
              // Al llegar aquí, un lector dice también qué se confirma.
              aria-describedby={text === null ? undefined : idOf(key, "aviso")}
              onClick={cancel}
            >
              {t("cancel")}
            </Button>
          </div>
        </div>
      );
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // Es del formulario: el panel que lo contiene sigue abierto.
      event.preventDefault();
      cancel();
    };
    const label =
      mode.kind === "rename"
        ? t("newName")
        : mode.kind === "move"
          ? t("folderOf", { name: mode.target.name })
          : mode.kind === "create-project"
            ? t("projectName")
            : mode.kind === "create-folder"
              ? t("folderName")
              : t("boardName");
    return (
      <form
        method="post"
        noValidate
        onSubmit={submitName}
        className="flex flex-col gap-2 py-2 pl-2"
      >
        {mode.kind === "move" ? (
          <div className="flex flex-col gap-1">
            <label htmlFor={idOf(key, "carpeta")} className="text-sm font-semibold">
              {label}
            </label>
            <select
              id={idOf(key, "carpeta")}
              ref={folderField}
              value={folder}
              onKeyDown={escape}
              onChange={(event) => {
                setFolder(event.target.value);
                setProblem(null);
              }}
              className="border-input bg-card min-h-12 rounded-control border px-3 md:min-h-11"
            >
              <option value="">{t("noFolder")}</option>
              {mode.folders.map((one) => (
                <option key={one.folderId} value={one.folderId} data-user-content>
                  {one.name}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <TextField
            id={idOf(key, "nombre")}
            label={label}
            autoComplete="off"
            ref={field}
            onKeyDown={escape}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setProblem(null);
            }}
            error={problem === "nameInvalid" ? errorText : undefined}
          />
        )}
        {problem !== null && problem !== "nameInvalid" ? (
          <FormMessage kind="error">{errorText}</FormMessage>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy}>
            {busy
              ? t("working")
              : mode.kind === "rename"
                ? t("save")
                : mode.kind === "move"
                  ? t("move")
                  : t("create")}
          </Button>
          <Button variant="ghost" onClick={cancel}>
            {t("cancel")}
          </Button>
        </div>
      </form>
    );
  }

  /** Botón `⋯` y su lista de acciones; sin acciones, nada. */
  function actionsFor(
    key: string,
    target: Target,
    items: { label: string; mode: Mode; initial?: string }[],
  ) {
    if (items.length === 0) return null;
    const open = menu === key;
    const triggerId = idOf(key, "acciones");
    return {
      trigger: (
        <button
          id={triggerId}
          type="button"
          className={iconButtonClass}
          aria-label={t("actions", { name: target.name })}
          aria-expanded={open}
          aria-controls={idOf(key, "menu")}
          onClick={() => setMenu(open ? null : key)}
        >
          <MoreHorizontal aria-hidden="true" className="size-5" />
        </button>
      ),
      list: open ? (
        <ul id={idOf(key, "menu")} className="flex flex-col py-1 pl-8">
          {items.map((item) => (
            <li key={item.label}>
              <button
                type="button"
                className="flex min-h-11 w-full items-center rounded-control px-2 text-left text-sm hover:bg-muted"
                onClick={() => start(item.mode, item.initial)}
              >
                {item.label}
              </button>
            </li>
          ))}
        </ul>
      ) : null,
    };
  }

  function boardRow(
    project: ProjectNode,
    board: BoardNode,
    folderId: string | null,
    depth: number,
  ) {
    const href = boardPath(slug, project.slug, board.slug);
    const target: Target = {
      kind: "board",
      id: board.boardId,
      name: board.name,
      projectSlug: project.slug,
      slug: board.slug,
      folderId,
    };
    const writable = !project.archived;
    const actions = actionsFor(board.boardId, target, [
      ...(create && writable
        ? [{ label: t("rename"), mode: { kind: "rename", target } as Mode, initial: board.name }]
        : []),
      ...(create && writable && project.folders.length > 0
        ? [
            {
              label: t("moveToFolder"),
              mode: { kind: "move", target, folders: project.folders } as Mode,
            },
          ]
        : []),
      ...(manage && writable
        ? [{ label: t("delete"), mode: { kind: "confirm", target, action: "delete" } as Mode }]
        : []),
    ]);
    return (
      <li key={board.boardId}>
        <div className={rowClass} style={{ paddingLeft: `${depth * 1.25}rem` }}>
          <span className="size-11 shrink-0" aria-hidden="true" />
          <Link
            href={href}
            prefetch={false}
            className={linkClass}
            aria-current={pathname === href ? "page" : undefined}
          >
            <LayoutDashboard aria-hidden="true" className="size-4 shrink-0" />
            <span className="truncate" data-user-content>
              {board.name}
            </span>
          </Link>
          {actions?.trigger}
        </div>
        {actions?.list}
        {formAt(board.boardId)}
      </li>
    );
  }

  function folderRow(project: ProjectNode, folder: FolderNode) {
    const open = !collapsed.has(folder.folderId);
    const target: Target = {
      kind: "folder",
      id: folder.folderId,
      name: folder.name,
      projectSlug: project.slug,
    };
    const writable = !project.archived;
    const actions = actionsFor(folder.folderId, target, [
      ...(create && writable
        ? [
            {
              label: t("newBoard"),
              mode: {
                kind: "create-board",
                projectId: project.projectId,
                projectSlug: project.slug,
                folderId: folder.folderId,
              } as Mode,
            },
            { label: t("rename"), mode: { kind: "rename", target } as Mode, initial: folder.name },
          ]
        : []),
      ...(manage && writable
        ? [{ label: t("delete"), mode: { kind: "confirm", target, action: "delete" } as Mode }]
        : []),
    ]);
    return (
      <li key={folder.folderId}>
        <div className={rowClass} style={{ paddingLeft: "1.25rem" }}>
          <button
            type="button"
            className={iconButtonClass}
            aria-expanded={open}
            aria-controls={idOf(folder.folderId, "hijos")}
            aria-label={t("toggle", { name: folder.name })}
            onClick={() => toggle(folder.folderId)}
          >
            <ChevronRight
              aria-hidden="true"
              className={`size-4 transition-transform duration-150 ${open ? "rotate-90" : ""}`}
            />
          </button>
          <span className="flex min-h-11 min-w-0 flex-1 items-center gap-2 px-2 text-sm">
            <Folder aria-hidden="true" className="size-4 shrink-0" />
            <span className="truncate" data-user-content>
              {folder.name}
            </span>
          </span>
          {actions?.trigger}
        </div>
        {actions?.list}
        {formAt(folder.folderId)}
        <ul id={idOf(folder.folderId, "hijos")} hidden={!open} className="appear">
          {folder.boards.map((board) => boardRow(project, board, folder.folderId, 2))}
        </ul>
      </li>
    );
  }

  function projectRow(project: ProjectNode) {
    const open = !collapsed.has(project.projectId);
    const href = projectPath(slug, project.slug);
    const target: Target = {
      kind: "project",
      id: project.projectId,
      name: project.name,
      archived: project.archived,
    };
    const items: { label: string; mode: Mode; initial?: string }[] = project.archived
      ? manage
        ? [{ label: t("unarchive"), mode: { kind: "confirm", target, action: "unarchive" } }]
        : []
      : [
          ...(create
            ? [
                {
                  label: t("newBoard"),
                  mode: {
                    kind: "create-board",
                    projectId: project.projectId,
                    projectSlug: project.slug,
                    folderId: null,
                  } as Mode,
                },
                {
                  label: t("newFolder"),
                  mode: { kind: "create-folder", projectId: project.projectId } as Mode,
                },
                {
                  label: t("rename"),
                  mode: { kind: "rename", target } as Mode,
                  initial: project.name,
                },
              ]
            : []),
          ...(manage
            ? [
                {
                  label: t("archive"),
                  mode: { kind: "confirm", target, action: "archive" } as Mode,
                },
              ]
            : []),
        ];
    const actions = actionsFor(project.projectId, target, items);
    const hasChildren = project.folders.length > 0 || project.boards.length > 0;
    return (
      <li key={project.projectId}>
        <div className={rowClass}>
          {hasChildren ? (
            <button
              type="button"
              className={iconButtonClass}
              aria-expanded={open}
              aria-controls={idOf(project.projectId, "hijos")}
              aria-label={t("toggle", { name: project.name })}
              onClick={() => toggle(project.projectId)}
            >
              <ChevronRight
                aria-hidden="true"
                className={`size-4 transition-transform duration-150 ${open ? "rotate-90" : ""}`}
              />
            </button>
          ) : (
            <span className="size-11 shrink-0" aria-hidden="true" />
          )}
          <Link
            href={href}
            prefetch={false}
            className={linkClass}
            aria-current={pathname === href ? "page" : undefined}
          >
            <span className="truncate" data-user-content>
              {project.name}
            </span>
          </Link>
          {actions?.trigger}
        </div>
        {actions?.list}
        {formAt(project.projectId)}
        {hasChildren ? (
          <ul id={idOf(project.projectId, "hijos")} hidden={!open} className="appear">
            {project.folders.map((folder) => folderRow(project, folder))}
            {project.boards.map((board) => boardRow(project, board, null, 1))}
          </ul>
        ) : null}
      </li>
    );
  }

  const active = structure.projects.filter((project) => !project.archived);
  const archived = structure.projects.filter((project) => project.archived);
  // Los archivados empiezan plegados: en `collapsed`, su clave marca lo contrario (abiertos).
  const archivedKey = "archivados";
  const archivedOpen = collapsed.has(archivedKey);

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2 pl-2">
        <h2 id={headingId} tabIndex={-1} className="text-muted-foreground text-sm font-semibold">
          {t("projects")}
        </h2>
        {create ? (
          <button
            id={idOf("root", "nuevo")}
            type="button"
            className={iconButtonClass}
            aria-label={t("newProject")}
            title={t("newProject")}
            onClick={() => start({ kind: "create-project" })}
          >
            <Plus aria-hidden="true" className="size-5" />
          </button>
        ) : null}
      </div>
      {formAt("root")}
      {active.length === 0 ? (
        <p className="text-muted-foreground px-2 text-sm">{t("noProjects")}</p>
      ) : (
        <ul className="flex flex-col">{active.map(projectRow)}</ul>
      )}
      {archived.length > 0 ? (
        <div className="flex flex-col">
          <button
            type="button"
            className="flex min-h-11 items-center gap-1 rounded-control text-sm text-muted-foreground hover:bg-muted"
            aria-expanded={archivedOpen}
            aria-controls={idOf(archivedKey, "hijos")}
            onClick={() => toggle(archivedKey)}
          >
            <ChevronRight
              aria-hidden="true"
              className={`ml-3.5 size-4 transition-transform duration-150 ${archivedOpen ? "rotate-90" : ""}`}
            />
            {t("archived")}
          </button>
          <ul id={idOf(archivedKey, "hijos")} hidden={!archivedOpen} className="appear">
            {archived.map(projectRow)}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
