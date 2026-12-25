// Protección de rutas (FLUJO, regla de acceso): sin cookie de sesión, toda página que no sea de
// cuenta o de invitación lleva a /entrar?volver=<ruta>. Es un filtro optimista: la cookie no se
// valida aquí; cada página y cada procedimiento comprueban la sesión de verdad. También pone la
// política de contenido de cada página, con su nonce (TRD §9).
import { resolveFocoEnv } from "@foco/core/env";
import { getSessionCookie } from "better-auth/cookies";
import { type NextRequest, NextResponse } from "next/server";
import { NONCE_HEADER, newNonce, pagePolicy, TRANSPORT_SECURITY } from "./server/security-headers";

export const LOGIN_PATH = "/entrar";
export const RETURN_PARAM = "volver";
/** Cabecera con la ruta pedida y su consulta, para que una página sepa adónde volver tras entrar
 * (`loadFromApi`). La pone siempre este proxy: lo que mande el cliente se sustituye. */
export const PATH_HEADER = "x-foco-path";

/** Páginas abiertas sin sesión, con sus subrutas. */
const PUBLIC_PAGES = ["/registro", "/entrar", "/verificar", "/recuperar", "/invitacion"];

export function isPublicPage(pathname: string): boolean {
  return PUBLIC_PAGES.some((page) => pathname === page || pathname.startsWith(`${page}/`));
}

/** Una ruta mal codificada (`/t/%E0%A4%A`) no puede existir, y Next respondería 500 al leerla. */
function isMalformed(pathname: string): boolean {
  try {
    decodeURIComponent(pathname);
    return false;
  } catch {
    return true;
  }
}

/** Lo que sale siempre de aquí. En producción el navegador no vuelve a probar por HTTP. */
function secured(response: NextResponse): NextResponse {
  if (resolveFocoEnv(process.env) === "production") {
    response.headers.set("Strict-Transport-Security", TRANSPORT_SECURITY);
  }
  return response;
}

export function proxy(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;
  const malformed = isMalformed(pathname);
  if (!malformed && !isPublicPage(pathname) && getSessionCookie(request) === null) {
    const login = new URL(LOGIN_PATH, request.nextUrl.origin);
    login.searchParams.set(RETURN_PARAM, `${pathname}${search}`);
    return secured(NextResponse.redirect(login));
  }
  const nonce = newNonce();
  const policy = pagePolicy(nonce, {
    development: process.env.NODE_ENV === "development",
    appUrl: process.env["APP_URL"],
    wsUrl: process.env["WS_PUBLIC_URL"],
  });
  const headers = new Headers(request.headers);
  headers.set(PATH_HEADER, `${pathname}${search}`);
  headers.set(NONCE_HEADER, nonce);
  // Next lee de aquí el nonce que pone en sus scripts.
  headers.set("Content-Security-Policy", policy);
  const init = { request: { headers } };
  const response = malformed
    ? // Ninguna página tiene esta dirección: sale la 404 de siempre.
      NextResponse.rewrite(new URL("/404", request.nextUrl.origin), init)
    : NextResponse.next(init);
  response.headers.set("Content-Security-Policy", policy);
  return secured(response);
}

export const config = {
  // Fuera: la API (responde 401 por sí misma), los recursos de Next, el buzón de desarrollo (que
  // decide solo) y los archivos que se piden sin sesión. Otra dirección con extensión es una página
  // que no existe.
  matcher: ["/((?!api/|_next/|dev/|(?:avisos-sw\\.js|favicon\\.ico|robots\\.txt)$).*)"],
};
