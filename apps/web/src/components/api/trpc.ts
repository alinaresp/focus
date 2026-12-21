// Cliente tRPC del navegador sobre TanStack Query (TRD §4): `useTRPC()` da las opciones de cada
// procedimiento para `useQuery` y `useMutation`.
import type { AppRouter } from "@foco/api";
import { routerType } from "@trpc/client";
import { createTRPCContext } from "@trpc/tanstack-react-query";

export const { TRPCProvider, useTRPC } = createTRPCContext({ router: routerType<AppRouter>() });
