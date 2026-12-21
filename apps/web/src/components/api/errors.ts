// Lo público de un error de la API en el navegador: el código tRPC y, si lo hay, el `reason`
// estable que pone `core` (api/src/errors.ts). Cualquier otro fallo (red) no trae ninguno.
import { TRPCClientError } from "@trpc/client";

export function apiError(error: unknown): { code?: string; reason?: string } {
  if (!(error instanceof TRPCClientError)) return {};
  const data: unknown = error.data;
  if (typeof data !== "object" || data === null) return {};
  const { code, reason } = data as { code?: unknown; reason?: unknown };
  return {
    ...(typeof code === "string" ? { code } : {}),
    ...(typeof reason === "string" ? { reason } : {}),
  };
}
