// Protección de rutas (FLUJO, regla de acceso): sin cookie de sesión, toda página que no sea de
// cuenta o de invitación lleva a /entrar?volver=<ruta>. Es un filtro optimista: la cookie no se
// valida aquí; cada página y cada procedimiento comprueban la sesión de verdad.
import { getSessionCookie } from "better-auth/cookies";
import { type NextRequest, NextResponse } from "next/server";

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

export function proxy(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;
  // Ninguna página tiene esta dirección: sale la 404 de siempre.
  if (isMalformed(pathname)) return NextResponse.rewrite(new URL("/404", request.nextUrl.origin));
  if (isPublicPage(pathname) || getSessionCookie(request) !== null) {
    const headers = new Headers(request.headers);
    headers.set(PATH_HEADER, `${pathname}${search}`);
    return NextResponse.next({ request: { headers } });
  }
  const login = new URL(LOGIN_PATH, request.nextUrl.origin);
  login.searchParams.set(RETURN_PARAM, `${pathname}${search}`);
  return NextResponse.redirect(login);
}

export const config = {
  // Fuera: la API (responde 401 por sí misma), los recursos de Next, el buzón de desarrollo (que
  // decide solo) y los archivos con extensión.
  matcher: ["/((?!api/|_next/|dev/|[^/]+\\.[a-z0-9]+$).*)"],
};
