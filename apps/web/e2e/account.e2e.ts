// Registro y entrada (FLUJO §1): alta sin enumeración, registro limitado, handle en vivo y la
// entrada con sus respuestas.
import { linkFromMailbox, sessionEmail, signUp } from "./support/account";
import { E2E_PASSWORD, OUTSIDER_EMAIL, WEB_URL } from "./support/env";
import { signUpWithForm } from "./support/sign-up-form";
import { expect, test } from "./support/test";
import { textOutsideCatalog } from "./support/visible-text";

const SENT = "Si el email no tenía cuenta, te enviamos un enlace para confirmarlo.";

test.describe("auth.sign-up-no-email-enumeration", () => {
  test("registrar un email nuevo o uno ya registrado se ve y responde igual", async ({
    page,
    browser,
  }) => {
    const first = await signUpWithForm(page, { name: "Nuria Gil", email: "nuria@foco.test" });
    expect(first.status()).toBe(200);
    // El formulario propone la prueba del alta (D31) y la cookie la lleva.
    const proof = (await first.request().allHeaders())["x-foco-signup-proof"];
    expect(proof).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await first.headerValue("set-cookie")).toContain(`=${proof};`);
    await expect(page.getByRole("heading", { name: "Revisa tu email" })).toBeFocused();
    await expect(page.getByText(SENT, { exact: false })).toBeVisible();
    expect(await textOutsideCatalog(page)).toEqual([]);
    const firstBody = await first.text();
    const firstScreen = await page.locator("main").innerText();

    // Otra persona, en otro navegador, intenta el mismo email con otro handle.
    const other = await browser.newPage();
    await other.context().setExtraHTTPHeaders({ "x-forwarded-for": "10.200.0.1" });
    const again = await signUpWithForm(other, {
      name: "Otra Persona",
      handle: "otra_persona",
      email: "nuria@foco.test",
    });
    expect(again.status()).toBe(200);
    expect(await again.text()).toBe(firstBody);
    await expect(other.getByRole("heading", { name: "Revisa tu email" })).toBeVisible();
    expect(await other.locator("main").innerText()).toBe(firstScreen);
    await other.close();
  });
});

test.describe("auth.signup-proof-per-browser", () => {
  test("dos pestañas del mismo navegador proponen la misma prueba del alta", async ({ page }) => {
    const other = await page.context().newPage();
    // Las dos envían a la vez, sin prueba guardada aún en el navegador.
    const [first, second] = await Promise.all([
      signUpWithForm(page, { name: "Pestaña Uno", email: OUTSIDER_EMAIL }),
      signUpWithForm(other, { name: "Pestaña Dos", handle: "pestana_dos", email: OUTSIDER_EMAIL }),
    ]);
    const proof = async (response: typeof first) =>
      (await response.request().allHeaders())["x-foco-signup-proof"];
    expect(await proof(first)).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await proof(second)).toBe(await proof(first));
    await other.close();
  });
});

test.describe("auth.signup-not-in-allowlist", () => {
  test("un email sin permiso ve lo mismo, no recibe nada y no puede entrar", async ({ page }) => {
    const response = await signUpWithForm(page, { name: "De Fuera", email: OUTSIDER_EMAIL });
    expect(response.status()).toBe(200);
    expect(await response.text()).toBe(JSON.stringify({ status: true }));
    await expect(page.getByText(SENT, { exact: false })).toBeVisible();

    await page.goto("/dev/buzon");
    await expect(
      page.getByTestId("mail-to").getByText(OUTSIDER_EMAIL, { exact: true }),
    ).toHaveCount(0);

    await page.goto("/entrar");
    await page.getByLabel("Email").fill(OUTSIDER_EMAIL);
    await page.getByLabel("Contraseña").fill(E2E_PASSWORD);
    await page.getByRole("button", { name: "Entrar" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toHaveText(
      "Email o contraseña incorrectos.",
    );
    expect(await sessionEmail(page)).toBeNull();
  });
});

test.describe("registro: handle", () => {
  test("se sugiere desde el nombre y dice si está libre o en uso", async ({ page }) => {
    await signUp(page, "pablo@foco.test");
    await page.goto("/registro");
    await page.getByLabel("Nombre").fill("Ána Pérez Ñu");
    const handle = page.getByLabel("Handle");
    await expect(handle).toHaveValue("ana_perez_nu");
    await expect(page.getByText("Disponible")).toBeVisible();

    // El de una cuenta existente (el alta de `signUp` usa la parte local del email).
    await handle.fill("pablo");
    await expect(page.getByText("Ya está en uso")).toBeVisible();
    await expect(handle).toHaveAttribute("aria-invalid", "true");
    expect(await textOutsideCatalog(page)).toEqual([]);

    // Tocado a mano, el nombre ya no lo cambia.
    await page.getByLabel("Nombre").fill("Otro Nombre");
    await expect(handle).toHaveValue("pablo");
  });

  test("errores de forma antes de enviar, sin llamar al servidor", async ({ page }) => {
    let calls = 0;
    page.on("request", (request) => {
      if (request.url().includes("/api/auth/sign-up")) calls += 1;
    });
    await page.goto("/registro");
    await page.getByLabel("Handle").fill("Con-Guion");
    await page.getByLabel("Contraseña").fill("Password2024!");
    await page.getByRole("button", { name: "Crear cuenta" }).click();
    await expect(page.getByText("Escribe tu nombre (hasta 100 caracteres).")).toBeVisible();
    await expect(
      page.getByText("De 3 a 30 caracteres: minúsculas, números y guion bajo."),
    ).toBeVisible();
    await expect(page.getByText("Escribe un email válido.")).toBeVisible();
    await expect(page.getByText("Es una contraseña demasiado común. Elige otra.")).toBeVisible();
    expect(calls).toBe(0);
    expect(await textOutsideCatalog(page)).toEqual([]);

    // Con el error a la vista, la sugerencia que llega desde el nombre se vuelve a validar.
    await page.getByRole("button", { name: "Crear cuenta" }).click();
    await page.getByLabel("Handle").fill("");
    await page.getByRole("button", { name: "Crear cuenta" }).click();
    await expect(page.getByLabel("Handle")).toHaveAttribute("aria-invalid", "true");
    await page.getByLabel("Nombre").fill("Teo Sol");
    await expect(page.getByLabel("Handle")).toHaveValue("teo_sol");
    await expect(page.getByLabel("Handle")).not.toHaveAttribute("aria-invalid", "true");
    await expect(page.getByText("Disponible")).toBeVisible();
  });

  test("el error del handle está en una región que se anuncia", async ({ page }) => {
    await page.goto("/registro");
    await expect(page.locator("#handle-error")).toHaveAttribute("aria-live", "polite");
  });
});

test.describe("formularios sin JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("no se envían: nada de credenciales en la URL", async ({ page }) => {
    for (const path of ["/entrar", "/registro"]) {
      await page.goto(path);
      await expect(page.getByRole("button", { name: /^(Entrar|Crear cuenta)$/ })).toBeDisabled();
      await expect(page.locator("main form")).toHaveAttribute("method", "post");
      await page.getByLabel("Email").fill("ana@foco.test");
      await page.getByLabel("Contraseña").fill("secreto-en-la-url-12");
      await page.getByLabel("Contraseña").press("Enter");
      await page.waitForTimeout(300);
      expect(page.url()).not.toContain("secreto");
      expect(new URL(page.url()).search).toBe("");
    }
  });
});

test.describe("entrar", () => {
  test("sin verificar: lo dice y deja reenviar; verificada: entra y vuelve a `volver`", async ({
    page,
  }) => {
    const response = await signUpWithForm(page, { name: "Sara Luz", email: "sara@foco.test" });
    expect(response.status()).toBe(200);

    await page.goto("/entrar?volver=%2Fw%2Festudio%3Fpestana%3Dx");
    await page.getByLabel("Email").fill("sara@foco.test");
    await page.getByLabel("Contraseña").fill(E2E_PASSWORD);
    await page.getByRole("button", { name: "Entrar" }).click();
    await expect(
      page.getByText(
        "Confirma tu email para entrar: busca el enlace en tu correo o pide uno nuevo.",
      ),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Reenviar enlace" })).toBeVisible();
    expect(await textOutsideCatalog(page)).toEqual([]);

    // Confirmar desde el enlace del buzón (en este navegador, el del alta).
    const link = await linkFromMailbox(page, "sara@foco.test", "/verificar?token=");
    await page.goto(link);
    await page.getByRole("button", { name: "Confirmar mi email" }).click();
    await page.waitForURL("**/w/nuevo");
    await page.request.post("/api/auth/sign-out", {
      headers: { origin: new URL(page.url()).origin },
    });
    expect(await sessionEmail(page)).toBeNull();

    await page.goto("/entrar?volver=%2Fw%2Festudio%3Fpestana%3Dx");
    await page.getByLabel("Email").fill("sara@foco.test");
    await page.getByLabel("Contraseña").fill(E2E_PASSWORD);
    await page.getByRole("button", { name: "Entrar" }).click();
    await page.waitForURL("**/w/estudio?pestana=x");
    expect((await sessionEmail(page))?.email).toBe("sara@foco.test");

    // Un `volver` de otro sitio no se sigue ni tras entrar bien: se queda en la web.
    await page.request.post("/api/auth/sign-out", {
      headers: { origin: new URL(page.url()).origin },
    });
    await page.goto("/entrar?volver=%2F.%2F%2Fmalo.test%2F");
    await page.getByLabel("Email").fill("sara@foco.test");
    await page.getByLabel("Contraseña").fill(E2E_PASSWORD);
    await page.getByRole("button", { name: "Entrar" }).click();
    // Al inicio, que para quien aún no tiene workspace es crearlo.
    await page.waitForURL((url) => url.pathname === "/w/nuevo");
    expect(new URL(page.url()).host).toBe(new URL(WEB_URL).host);
  });

  test("contraseña equivocada: mensaje neutro; `volver` externo no se sigue", async ({ page }) => {
    await page.goto("/entrar?volver=https%3A%2F%2Fmalo.test%2F");
    await page.getByLabel("Email").fill("nadie@foco.test");
    await page.getByLabel("Contraseña").fill("no-es-esta-contraseña");
    await page.getByRole("button", { name: "Entrar" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toHaveText(
      "Email o contraseña incorrectos.",
    );
    expect(new URL(page.url()).pathname).toBe("/entrar");
    expect(await textOutsideCatalog(page)).toEqual([]);
  });
});

test.describe("auth.password-reset-flow", () => {
  // Contraseña de prueba; montada por partes, como en core, para no parecer una clave.
  const NEW_PASSWORD = ["tejado", "azul", "sobre", "la", "colina", "9"].join("-");
  const SENT_RESET = "Si hay una cuenta con ese email, te hemos enviado un enlace.";

  test("pedir el enlace, elegir la nueva y entrar; las demás sesiones se cierran", async ({
    page,
    browser,
  }) => {
    // Cuenta verificada con la sesión abierta en este navegador.
    await signUp(page, "ursula@foco.test");
    await page.goto(await linkFromMailbox(page, "ursula@foco.test", "/verificar?token="));
    await page.getByRole("button", { name: "Confirmar mi email" }).click();
    await page.waitForURL("**/w/nuevo");

    // En otro dispositivo, sin recordar la contraseña.
    const other = await browser.newPage();
    await other.context().setExtraHTTPHeaders({ "x-forwarded-for": "10.201.0.1" });
    await other.goto("/entrar");
    await other.getByRole("link", { name: "¿Olvidaste tu contraseña?" }).click();
    await other.waitForURL("**/recuperar");
    await other.getByLabel("Email").fill("ursula@foco.test");
    await other.getByRole("button", { name: "Enviar enlace" }).click();
    await expect(other.getByText(SENT_RESET, { exact: false })).toBeVisible();
    expect(await textOutsideCatalog(other)).toEqual([]);

    const link = await linkFromMailbox(other, "ursula@foco.test", "/recuperar?token=");
    expect(new URL(link).origin).toBe(WEB_URL);
    await other.goto(link);
    await expect(other.getByRole("heading", { name: "Elige una contraseña nueva" })).toBeVisible();
    expect(await textOutsideCatalog(other)).toEqual([]);
    await other.getByLabel("Contraseña nueva").fill(NEW_PASSWORD);
    await other.getByRole("button", { name: "Guardar contraseña" }).click();
    // Entra y va al inicio: sin workspace todavía, crearlo.
    await other.waitForURL((url) => url.pathname === "/w/nuevo");
    expect((await sessionEmail(other))?.email).toBe("ursula@foco.test");

    // La sesión del primer navegador se cerró; la contraseña vieja ya no vale y la nueva sí.
    expect(await sessionEmail(page)).toBeNull();
    const signIn = (password: string) =>
      page.request.post("/api/auth/sign-in/email", {
        headers: { origin: WEB_URL },
        data: { email: "ursula@foco.test", password },
      });
    expect((await signIn(E2E_PASSWORD)).status()).toBe(401);
    expect((await signIn(NEW_PASSWORD)).status()).toBe(200);

    // El enlace sirve una sola vez.
    await other.goto(link);
    await other.getByLabel("Contraseña nueva").fill("otra-contraseña-larga-77");
    await other.getByRole("button", { name: "Guardar contraseña" }).click();
    await expect(other.getByText("El enlace no es válido o ha caducado.")).toBeVisible();
    await expect(other.getByRole("link", { name: "Pedir otro enlace" })).toBeVisible();
    expect(await textOutsideCatalog(other)).toEqual([]);
    await other.close();
  });

  test("un email sin cuenta ve el mismo mensaje y no recibe nada", async ({ page }) => {
    await page.goto("/recuperar");
    await page.getByLabel("Email").fill("nadie-sin-cuenta@foco.test");
    const response = page.waitForResponse((r) =>
      r.url().endsWith("/api/auth/request-password-reset"),
    );
    await page.getByRole("button", { name: "Enviar enlace" }).click();
    expect((await response).status()).toBe(200);
    await expect(page.getByText(SENT_RESET, { exact: false })).toBeVisible();
    // Al corregir el email, el aviso del anterior desaparece.
    await page.getByLabel("Email").fill("otra-direccion@foco.test");
    await expect(page.getByText(SENT_RESET, { exact: false })).toHaveCount(0);
    await page.goto("/dev/buzon");
    await expect(
      page.getByTestId("mail-to").getByText("nadie-sin-cuenta@foco.test", { exact: true }),
    ).toHaveCount(0);
  });

  test("sin verificar, con otra sesión abierta: cambia la contraseña sin entrar en esa sesión", async ({
    page,
  }) => {
    // Este navegador tiene abierta la sesión de Teo (verificada).
    await signUp(page, "teo@foco.test");
    await page.goto(await linkFromMailbox(page, "teo@foco.test", "/verificar?token="));
    await page.getByRole("button", { name: "Confirmar mi email" }).click();
    await page.waitForURL("**/w/nuevo");

    // Wendy se registró pero no confirmó su email; restablece su contraseña desde aquí.
    await signUp(page, "wendy@foco.test");
    expect(
      (
        await page.request.post("/api/auth/request-password-reset", {
          headers: { origin: WEB_URL },
          data: { email: "wendy@foco.test" },
        })
      ).status(),
    ).toBe(200);
    await page.goto(await linkFromMailbox(page, "wendy@foco.test", "/recuperar?token="));
    await page.getByLabel("Contraseña nueva").fill(NEW_PASSWORD);
    await page.getByRole("button", { name: "Guardar contraseña" }).click();
    await expect(page.getByText("Contraseña cambiada. Ya puedes entrar con ella.")).toBeVisible();
    const toSignIn = page.getByRole("link", { name: "Ir a Entrar" });
    await expect(toSignIn).toBeFocused();
    // El enlace enfocado lleva la confirmación como descripción (se lee al recibir el foco).
    await expect(toSignIn).toHaveAccessibleDescription(
      "Contraseña cambiada. Ya puedes entrar con ella.",
    );
    expect(new URL(page.url()).pathname).toBe("/recuperar");
    expect((await sessionEmail(page))?.email).toBe("teo@foco.test");
    expect(await textOutsideCatalog(page)).toEqual([]);
  });
});
