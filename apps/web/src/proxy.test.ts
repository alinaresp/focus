// auth.protected-route-redirects: sin sesión, una página protegida lleva a /entrar?volver=<ruta>;
// las de cuenta e invitación se abren, y con cookie de sesión se pasa (la página la valida).
import { describe, expect, test } from "bun:test";
import { NextRequest } from "next/server";
import { join } from "node:path";
import { proxy } from "./proxy";

const ORIGIN = "http://foco.test";
const request = (path: string, cookie?: string) =>
  new NextRequest(`${ORIGIN}${path}`, cookie === undefined ? {} : { headers: { cookie } });

describe("auth.protected-route-redirects", () => {
  test.each(["/", "/me", "/w/estudio/ajustes/personas", "/t/FOC-42", "/w/nuevo"])(
    "sin sesión, %s lleva a /entrar con la ruta en volver",
    (path) => {
      const response = proxy(request(path));
      expect(response.status).toBe(307);
      const location = new URL(response.headers.get("location") ?? "");
      expect(location.origin).toBe(ORIGIN);
      expect(location.pathname).toBe("/entrar");
      expect(location.searchParams.get("volver")).toBe(path);
    },
  );

  test("con sesión, la página recibe la ruta pedida con su consulta; la del cliente no cuenta", () => {
    const response = proxy(
      new NextRequest(`${ORIGIN}/me?origen=correo`, {
        headers: { cookie: "better-auth.session_token=x.y", "x-foco-path": "//malo.test" },
      }),
    );
    expect(response.headers.get("x-middleware-request-x-foco-path")).toBe("/me?origen=correo");
  });

  test("la consulta de la ruta viaja en volver, codificada", () => {
    const response = proxy(request("/w/estudio/p/web/b/tablero?vista=lista&orden=fecha"));
    const location = new URL(response.headers.get("location") ?? "");
    expect(location.searchParams.get("volver")).toBe(
      "/w/estudio/p/web/b/tablero?vista=lista&orden=fecha",
    );
    expect([...location.searchParams.keys()]).toEqual(["volver"]);
  });

  test("un Host ajeno no cambia el destino: la redirección es al origen de la petición", () => {
    const response = proxy(
      new NextRequest(`${ORIGIN}/me`, {
        headers: { host: "malicioso.test", "x-forwarded-host": "malicioso.test" },
      }),
    );
    expect(new URL(response.headers.get("location") ?? "").host).toBe("foco.test");
  });

  test.each([
    "/entrar",
    "/registro",
    "/verificar",
    "/recuperar",
    "/recuperar/abc",
    "/invitacion/0190",
  ])("%s se abre sin sesión", (path) => {
    const response = proxy(request(path));
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  test("rutas que solo se parecen a las de cuenta siguen protegidas", () => {
    for (const path of ["/entrarx", "/registro-falso", "/me/entrar"]) {
      expect(proxy(request(path)).status).toBe(307);
    }
  });

  test("con cookie de sesión pasa (también con el prefijo __Secure- de HTTPS)", () => {
    for (const cookie of [
      "better-auth.session_token=abc.def",
      "__Secure-better-auth.session_token=abc.def",
    ]) {
      const response = proxy(request("/me", cookie));
      expect(response.headers.get("location")).toBeNull();
    }
  });

  test("otra cookie cualquiera no cuenta como sesión", () => {
    expect(proxy(request("/me", "better-auth.session_data=xyz; tema=oscuro")).status).toBe(307);
  });

  test("web.security-headers: la página recibe un nonce propio, y el del cliente no cuenta", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 2; i++) {
      const response = proxy(
        new NextRequest(`${ORIGIN}/entrar`, {
          headers: { "x-nonce": "mio", "content-security-policy": "script-src 'nonce-mio'" },
        }),
      );
      const policy = response.headers.get("content-security-policy")!;
      const nonce = response.headers.get("x-middleware-request-x-nonce")!;
      expect(nonce).not.toBe("mio");
      expect(policy).toContain(`'nonce-${nonce}'`);
      // Next lee el nonce de la política que llega con la petición: es la misma.
      expect(response.headers.get("x-middleware-request-content-security-policy")).toBe(policy);
      seen.add(nonce);
    }
    expect(seen.size).toBe(2);
  });

  test("web.security-headers: solo en producción pide HTTPS para siempre", () => {
    const { FOCO_ENV, NODE_ENV } = process.env;
    const set = (values: Record<string, string | undefined>) => {
      for (const [name, value] of Object.entries(values)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    };
    try {
      for (const [env, build, value] of [
        ["production", "test", "max-age=31536000"],
        ["test", "production", null],
        // Sin poner, manda NODE_ENV (D30).
        ["", "production", "max-age=31536000"],
        [undefined, "development", null],
      ] as const) {
        set({ FOCO_ENV: env, NODE_ENV: build });
        // También en la redirección a entrar, que es lo primero que ve quien no tiene sesión.
        for (const path of ["/entrar", "/me"]) {
          expect(proxy(request(path)).headers.get("strict-transport-security")).toBe(value);
        }
      }
    } finally {
      set({ FOCO_ENV, NODE_ENV });
    }
  });

  test("una dirección mal codificada sale por la 404, también con su política", () => {
    const response = proxy(request("/t/%E0%A4%A", "better-auth.session_token=x.y"));
    expect(response.headers.get("x-middleware-rewrite")).toBe(`${ORIGIN}/404`);
    expect(response.headers.get("content-security-policy")).toContain("'nonce-");
  });

  test("el matcher deja fuera la API, los recursos de Next y el buzón, y cubre las páginas", () => {
    const pages = [
      "/",
      "/me",
      "/w/estudio/ajustes/general",
      "/t/FOC-42",
      "/entrar",
      // No es ningún archivo: su 404 lleva la política como cualquier página.
      "/missing.html",
      "/w/avisos-sw.js",
    ];
    const outside = [
      "/api/trpc/workspaces.list",
      "/api/auth/get-session",
      "/_next/static/a.js",
      "/dev/buzon",
      "/favicon.ico",
      "/robots.txt",
      "/avisos-sw.js",
    ];
    const run = Bun.spawnSync(
      ["bun", join(import.meta.dir, "..", "test", "proxy-matcher.ts"), ...pages, ...outside],
      {
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    expect(run.stderr.toString()).toBe("");
    const matched = JSON.parse(run.stdout.toString()) as Record<string, boolean>;
    const matches = (url: string) => matched[url];
    for (const path of pages) {
      expect(matches(path)).toBe(true);
    }
    for (const path of outside) {
      expect(matches(path)).toBe(false);
    }
  });
});

test("adv.malformed-url-not-found: una ruta mal codificada no llega a Next, con sesión o sin ella", () => {
  for (const cookie of [undefined, "better-auth.session_token=x.y"]) {
    const response = proxy(request("/t/%E0%A4%A", cookie));
    expect(response.headers.get("x-middleware-rewrite")).toBe(`${ORIGIN}/404`);
  }
});
