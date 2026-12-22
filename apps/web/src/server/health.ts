// Respuesta HTTP de `/api/health` (TRD §13, D18), aparte de la ruta para probarla sin Next:
// `?scope=self` mira solo la web y su base; sin él, también el worker.
import { checkHealth, type Db } from "@foco/core";

export async function healthResponse(
  request: Request,
  deps: { db: Db; workerUrl: string; timeoutMs?: number },
): Promise<Response> {
  const scope = new URL(request.url).searchParams.get("scope") === "self" ? "self" : "all";
  const report = await checkHealth({ ...deps, scope });
  return Response.json(report.body, {
    status: report.status,
    headers: { "cache-control": "no-store" },
  });
}
