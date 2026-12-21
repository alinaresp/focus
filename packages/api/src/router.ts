// Router de Foco (TRD §6, D7): la única API de dominio para web, CLI y MCP.
import { invitationsRouter } from "./routers/invitations";
import { peopleRouter } from "./routers/people";
import { workspacesRouter } from "./routers/workspaces";
import { router } from "./trpc";

export const appRouter = router({
  workspaces: workspacesRouter,
  people: peopleRouter,
  invitations: invitationsRouter,
});

export type AppRouter = typeof appRouter;
