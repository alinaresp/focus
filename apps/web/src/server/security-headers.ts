// Cabeceras de seguridad de la web (TRD §9). Las fijas van en `next.config.ts`, para toda respuesta;
// la política de contenido de una página lleva un nonce propio de cada petición y la pone el proxy.
// Sin nada de Next: se prueba sola.

/** Cabecera con la que el marco de la página recibe el nonce. La pone siempre el proxy. */
export const NONCE_HEADER = "x-nonce";

/** Para toda respuesta: páginas, API, recursos y redirecciones. */
export const STATIC_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Las direcciones llevan nombres de proyectos e ids de invitación: a otro sitio no va ninguna.
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "X-Frame-Options", value: "DENY" },
] as const;

/** Para la API, que nunca es una página: abierta en una pestaña no carga ni ejecuta nada. */
export const API_POLICY = "default-src 'none'; frame-ancestors 'none'";

/** Un año. Sin `includeSubDomains`: los demás subdominios son del autor, no de Foco. */
export const TRANSPORT_SECURITY = "max-age=31536000";

export function newNonce(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
}

/** El origen del WebSocket: `WS_PUBLIC_URL` puede ser una ruta de este mismo sitio (`/ws`). Se dice
 * siempre, porque no todos los navegadores cuentan `ws(s):` del propio sitio dentro de `'self'`. */
function socketOrigin(wsUrl: string | undefined, appUrl: string | undefined): string | null {
  if (appUrl === undefined || !URL.canParse(wsUrl ?? "/ws", appUrl)) return null;
  const url = new URL(wsUrl ?? "/ws", appUrl);
  if (url.protocol === "https:") url.protocol = "wss:";
  if (url.protocol === "http:") url.protocol = "ws:";
  return `${url.protocol}//${url.host}`;
}

export interface PageEnvironment {
  /** `next dev`: React y sus herramientas usan `eval` y estilos sin nonce. */
  development: boolean;
  appUrl: string | undefined;
  wsUrl: string | undefined;
}

export function pagePolicy(nonce: string, env: PageEnvironment): string {
  const socket = socketOrigin(env.wsUrl, env.appUrl);
  const directives: Record<string, readonly string[]> = {
    "default-src": ["'self'"],
    // Solo los scripts con el nonce de esta respuesta y los que ellos cargan: uno colado en un título,
    // un comentario o una dirección no se ejecuta.
    "script-src": [
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
      ...(env.development ? ["'unsafe-eval'"] : []),
    ],
    "style-src": ["'self'", env.development ? "'unsafe-inline'" : `'nonce-${nonce}'`],
    // El servidor escribe atributos `style` (sangrías, alturas de la lista): no ejecutan nada.
    "style-src-attr": ["'unsafe-inline'"],
    // La foto de una cuenta puede estar en cualquier sitio con HTTPS.
    "img-src": ["'self'", "data:", "https:"],
    "font-src": ["'self'"],
    "connect-src": ["'self'", ...(socket === null ? [] : [socket])],
    "object-src": ["'none'"],
    "frame-src": ["'none'"],
    "base-uri": ["'none'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };
  const policy = Object.entries(directives).map(([name, values]) => `${name} ${values.join(" ")}`);
  // Solo con HTTPS: en local rompería la carga de los propios recursos.
  if (env.appUrl?.startsWith("https:")) policy.push("upgrade-insecure-requests");
  return policy.join("; ");
}
