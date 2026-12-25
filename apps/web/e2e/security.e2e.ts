// web.security-headers (F2-T14k, TRD §9): toda respuesta lleva las cabeceras fijas; cada página, su
// política con un nonce propio; HTTPS para siempre, solo en producción; y un script colado no corre.
// Que ninguna página legítima choque con la política lo mira cada E2E (`support/test.ts`).
import { PRODUCTION_URL, WEB_URL } from "./support/env";
import { expect, test } from "./support/test";

test("web.security-headers: en páginas, API, recursos, redirecciones y errores", async ({
  request,
}) => {
  const page = await request.get("/entrar");
  const asset = /\/_next\/static\/[^"]+\.js/.exec(await page.text())![0];
  const paths = ["/entrar", "/me", "/no/existe", "/t/%E0%A4%A", "/api/health?scope=self", asset];
  for (const [origin, transport] of [
    [WEB_URL, undefined],
    [PRODUCTION_URL, "max-age=31536000"],
  ] as const) {
    for (const path of [...paths, "/api/trpc/nada", "/avisos-sw.js"]) {
      const headers = (await request.get(`${origin}${path}`, { maxRedirects: 0 })).headers();
      expect(headers, `${origin}${path}`).toMatchObject({
        "x-content-type-options": "nosniff",
        "referrer-policy": "same-origin",
        "x-frame-options": "DENY",
      });
      expect(headers["x-powered-by"]).toBeUndefined();
      if (path.startsWith("/api/")) {
        expect(headers["content-security-policy"]).toBe(
          "default-src 'none'; frame-ancestors 'none'",
        );
      }
    }
    for (const path of ["/entrar", "/me"]) {
      const headers = (await request.get(`${origin}${path}`, { maxRedirects: 0 })).headers();
      expect(headers["strict-transport-security"], `${origin}${path}`).toBe(transport);
    }
  }
});

test("web.security-headers: todos los scripts llevan el nonce de su petición, que no se repite", async ({
  request,
}) => {
  const nonces = new Set<string>();
  // Dos veces: una página guardada al compilar repetiría el nonce o no lo llevaría.
  for (const path of [
    "/entrar",
    "/entrar",
    "/registro",
    "/recuperar",
    "/verificar",
    // Sin sesión lleva a entrar; en una ruta pública, la 404 de verdad, también con extensión.
    "/no/existe",
    "/missing.html",
    "/registro/no-existe",
    "/registro/no-existe.html",
  ]) {
    const response = await request.get(path);
    if (path.startsWith("/registro/")) expect(response.status(), path).toBe(404);
    const policy = response.headers()["content-security-policy"] ?? "";
    const nonce = /'nonce-([^']+)'/.exec(policy)?.[1];
    expect(nonce, path).toBeDefined();
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).not.toContain("unsafe-eval");
    nonces.add(nonce!);
    const scripts = (await response.text()).match(/<script\b[^>]*>/g) ?? [];
    expect(scripts.length, path).toBeGreaterThan(0);
    for (const script of scripts) expect(script, path).toContain(`nonce="${nonce}"`);
  }
  expect(nonces.size).toBe(9);
});

test("web.security-headers: un script colado en la página no se ejecuta", async ({
  page,
  blocked,
}) => {
  // Como lo dejaría un texto sin escapar: en el HTML de la respuesta, con sus cabeceras.
  await page.route("**/entrar", async (route) => {
    const response = await route.fetch();
    const html = (await response.text()).replace(
      "</body>",
      `<script>window.colado = true</script><img src="/no-existe.png" onerror="window.colado = true"></body>`,
    );
    expect(html).toContain("colado");
    await route.fulfill({ response, body: html });
  });
  await page.goto("/entrar");
  await expect(page.getByRole("button", { name: "Entrar" })).toBeEnabled();
  await expect.poll(() => blocked.length).toBeGreaterThanOrEqual(2);
  expect(await page.evaluate(() => "colado" in window)).toBe(false);
  blocked.length = 0;
});
