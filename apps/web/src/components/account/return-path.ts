// `volver` de /entrar (lo pone proxy.ts): solo una ruta de la propia web. Una URL absoluta, una
// ruta con `//` o `/\` (que el navegador lee como otro host) o la API llevan al inicio.
const BASE = "http://foco.invalid";

export function safeReturnPath(value: string | null | undefined): string {
  if (typeof value !== "string" || !value.startsWith("/") || /^\/[/\\]/.test(value)) return "/";
  let url: URL;
  try {
    url = new URL(value, BASE);
  } catch {
    return "/";
  }
  if (url.origin !== BASE || url.pathname.startsWith("/api/")) return "/";
  const path = `${url.pathname}${url.search}${url.hash}`;
  // La normalización puede dejar `//host` (`/.//malo.test`): se comprueba también el resultado.
  return /^\/[/\\]/.test(path) ? "/" : path;
}
