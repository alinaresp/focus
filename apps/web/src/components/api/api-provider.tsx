"use client";

// Proveedor de la API en el navegador: un QueryClient por pestaña y el cliente tRPC por lotes. Sin
// streaming: el servidor lo rechaza para no perder las cookies que renueve (handler.ts).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createTRPCClient, httpBatchLink, routerType } from "@trpc/client";
import type { AppRouter } from "@foco/api";
import { useState, type ReactNode } from "react";
import { TRPCProvider } from "./trpc";

export function ApiProvider({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          // Un 4xx no mejora al repetirlo; la caché vive mientras la pantalla esté abierta.
          queries: { retry: false, staleTime: 30_000, refetchOnWindowFocus: false },
          mutations: { retry: false },
        },
      }),
  );
  const [trpcClient] = useState(() =>
    createTRPCClient({
      router: routerType<AppRouter>(),
      links: [httpBatchLink({ url: "/api/trpc" })],
    }),
  );
  return (
    <QueryClientProvider client={queryClient}>
      <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
        {children}
      </TRPCProvider>
    </QueryClientProvider>
  );
}
