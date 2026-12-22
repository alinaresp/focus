// Entrada de la imagen de producción (docker/web.Dockerfile), empaquetada con Bun como start.mjs
// junto a la salida standalone. Valida las variables antes de cargar el servidor de Next: con una
// que falta, el proceso sale con 1 nombrándola sin llegar a abrir el puerto
// (env.missing-variable-fails-fast). `instrumentation.ts` vuelve a validarlas al arrancar Next.
import { loadEnvOrExit } from "@foco/core/env";

loadEnvOrExit("web");
// Ruta calculada: el empaquetador no debe meter aquí el servidor de Next.
const serverPath = ["apps", "web", "server.js"].join("/");
await import(new URL(`./${serverPath}`, import.meta.url).href);
