// Protección de rutas (FLUJO, regla de acceso): sin cookie de sesión, toda página que no sea de
// cuenta o de invitación lleva a /entrar?volver=<ruta>. Es un filtro optimista: la cookie no se
// valida aquí; cada página y cada procedimiento comprueban la sesión de verdad.
import { getSessionCookie } from "better-auth/cookies";
import { type NextRequest, NextResponse } from "next/server";

export const LOGIN_PATH = "/entrar";
export const RETURN_PARAM = "volver";

/** Páginas abiertas sin sesión, con sus subrutas. */
const PUBLIC_PAGES = ["/registro", "/entrar", "/verificar", "/recuperar", "/invitacion"];

export function isPublicPage(pathname: string): boolean {
  return PUBLIC_PAGES.some((page) => pathname === page || pathname.startsWith(`${page}/`));
}

export function proxy(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;
  if (isPublicPage(pathname) || getSessionCookie(request) !== null) return NextResponse.next();
  const login = new URL(LOGIN_PATH, request.nextUrl.origin);
  login.searchParams.set(RETURN_PARAM, `${pathname}${search}`);
  return NextResponse.redirect(login);
}

export const config = {
  // Fuera: la API (responde 401 por sí misma), los recursos de Next, el buzón de desarrollo (que
  // decide solo) y los archivos con extensión.
  matcher: ["/((?!api/|_next/|dev/|[^/]+\\.[a-z0-9]+$).*)"],
};
