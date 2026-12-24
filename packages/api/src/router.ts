// Router de Foco (TRD §6, D7): la única API de dominio para web, CLI y MCP.
import { checklistsRouter } from "./routers/checklists";
import { columnsRouter } from "./routers/columns";
import { focusRouter } from "./routers/focus";
import { invitationsRouter } from "./routers/invitations";
import { peopleRouter } from "./routers/people";
import { sessionRouter } from "./routers/session";
import { boardsRouter, foldersRouter, projectsRouter } from "./routers/structure";
import { tagsRouter } from "./routers/tags";
import { tasksRouter } from "./routers/tasks";
import { tokensRouter } from "./routers/tokens";
import { trashRouter } from "./routers/trash";
import { workspacesRouter } from "./routers/workspaces";
import { router } from "./trpc";

export const appRouter = router({
  workspaces: workspacesRouter,
  people: peopleRouter,
  invitations: invitationsRouter,
  session: sessionRouter,
  projects: projectsRouter,
  folders: foldersRouter,
  boards: boardsRouter,
  columns: columnsRouter,
  tags: tagsRouter,
  tasks: tasksRouter,
  tokens: tokensRouter,
  trash: trashRouter,
  checklists: checklistsRouter,
  focus: focusRouter,
});

export type AppRouter = typeof appRouter;
