// Salud de la web (TRD §13, D18). `?scope=self`, la que vigila Coolify: la web y su base, sin el
// worker: que el worker caiga no pone la web en mal estado. Sin `scope`, el agregado para el smoke y
// el README: también el `/health` del worker (`WORKER_URL`).
import { healthResponse } from "../../../server/health";
import { server } from "../../../server/services";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const { db, env } = server();
  return healthResponse(request, { db, workerUrl: env.WORKER_URL });
}
