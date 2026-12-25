import { randomBytes } from "node:crypto";
import pino from "pino";
// Better Auth configurado (TRD §9): rutas del plugin cerradas, registro limitado sin enumeración,
// política de contraseñas, verificación obligatoria y límites por IP y por email.
import { afterAll, beforeAll, describe, expect, setSystemTime, test } from "bun:test";
import { organization as organizationPlugin } from "better-auth/plugins";
import { eq, sql } from "drizzle-orm";
import { pgFailure } from "../../test/db";
import {
  account,
  invitation,
  member,
  organization,
  session,
  user,
  verification,
} from "../db/schema/auth";
import { createTestDb, type TestDb } from "../../test/db";
import {
  APP_URL,
  createTestAuth,
  freshIp,
  NEW_STRONG_PASSWORD,
  resetPassword,
  resetTokenOf,
  STRONG_PASSWORD,
} from "../../test/auth";
import { session as sessionActor } from "../../test/invitations";
import { issueToken } from "../../test/tokens";
import { verifyToken } from "../tokens/verify";
import {
  AUTH_BASE_PATH,
  HANDLE_AVAILABLE_PATH,
  ORGANIZATION_OPEN_ROUTES,
  organizationRoutes,
  RATE_LIMITS,
  sanitizeAuthLog,
  RESET_PAGE_PATH,
  signupCookieName,
  VERIFY_PAGE_PATH,
} from "./better-auth";
import { newSignupProof, SIGNUP_PROOF_HEADER, SIGNUP_PROOF_PATTERN } from "../schemas/account";
import { checkPassword } from "./password-policy";

let db: TestDb;
let t: ReturnType<typeof createTestAuth>;

beforeAll(async () => {
  db = await createTestDb();
  t = createTestAuth(db);
});
afterAll(() => db.close());

/** Nombres de las cookies; la del alta lleva el email cifrado en el nombre, que se iguala. */
const cookieNames = (cookies: string[]) =>
  cookies.map((cookie) =>
    cookie.split("=")[0]!.replace(/^foco_signup_[0-9a-f]+$/, "foco_signup_*"),
  );

const signUpBody = (email: string, handle: string) => ({
  name: "Persona de prueba",
  email,
  password: STRONG_PASSWORD,
  handle,
  timezone: "Europe/Madrid",
});
const proofValue = () => randomBytes(32).toString("base64url");

const userCount = async (email: string) =>
  (await db.select({ id: user.id }).from(user).where(eq(user.email, email))).length;

/** Workspace con una cuenta como miembro, escrito directamente (como hará `core`). */
async function workspaceWith(userId: string, role: string, key: string) {
  // La base exige un owner al confirmar: si la cuenta no lo es, se crea uno de relleno.
  return db.transaction(async (tx) => {
    const [org] = await tx
      .insert(organization)
      .values({ name: `Workspace ${key}`, slug: key.toLowerCase(), key })
      .returning({ id: organization.id });
    await tx.insert(member).values({ organizationId: org!.id, userId, role });
    if (role !== "owner") {
      const handle = `owner_${key.toLowerCase()}`;
      const [owner] = await tx
        .insert(user)
        .values({ name: handle, email: `${handle}@foco.test`, handle, emailVerified: true })
        .returning({ id: user.id });
      await tx.insert(member).values({ organizationId: org!.id, userId: owner!.id, role: "owner" });
    }
    return org!.id;
  });
}

async function invite(email: string, organizationId: string, inviterId: string, expiresIn: string) {
  await db.insert(invitation).values({
    organizationId,
    email,
    role: "member",
    status: "pending",
    inviterId,
    expiresAt: sql`now() + ${expiresIn}::interval`,
  });
}

describe("auth.organization-new-route-closed", () => {
  // Las rutas del plugin en better-auth 1.7.31, clasificadas. Si una actualización añade o quita
  // una, este test falla: la nueva ya nace cerrada, pero alguien tiene que decidir si se abre.
  const KNOWN = [
    "/organization/accept-invitation",
    "/organization/add-team-member",
    "/organization/cancel-invitation",
    "/organization/check-slug",
    "/organization/create",
    "/organization/create-role",
    "/organization/create-team",
    "/organization/delete",
    "/organization/delete-role",
    "/organization/get-active-member",
    "/organization/get-active-member-role",
    "/organization/get-full-organization",
    "/organization/get-invitation",
    "/organization/get-organization",
    "/organization/get-role",
    "/organization/has-permission",
    "/organization/invite-member",
    "/organization/leave",
    "/organization/list",
    "/organization/list-invitations",
    "/organization/list-members",
    "/organization/list-roles",
    "/organization/list-team-members",
    "/organization/list-teams",
    "/organization/list-user-invitations",
    "/organization/list-user-teams",
    "/organization/reject-invitation",
    "/organization/remove-member",
    "/organization/remove-team",
    "/organization/remove-team-member",
    "/organization/set-active",
    "/organization/set-active-team",
    "/organization/update",
    "/organization/update-member-role",
    "/organization/update-role",
    "/organization/update-team",
  ];

  test("las rutas del plugin, con todas sus funciones activadas, son exactamente las conocidas", () => {
    const all = organizationRoutes(
      organizationPlugin({ teams: { enabled: true }, dynamicAccessControl: { enabled: true } }),
    );
    expect(all).toEqual(KNOWN.toSorted());
  });

  test("todas están en disabledPaths, set-active incluida (D38)", () => {
    const disabled = new Set(t.auth.options.disabledPaths);
    const routes = organizationRoutes(organizationPlugin());
    for (const route of routes) {
      expect(disabled.has(route)).toBe(
        !(ORGANIZATION_OPEN_ROUTES as readonly string[]).includes(route),
      );
    }
  });
});

describe("auth.organization-http-routes-closed", () => {
  test("cada ruta del plugin responde 404 por HTTP, también a un guest y set-active (D38)", async () => {
    const guestEmail = "bea@foco.test";
    const cookies = await t.signedIn(guestEmail);
    const [guest] = await db.select({ id: user.id }).from(user).where(eq(user.email, guestEmail));
    const workspaceId = await workspaceWith(guest!.id, "guest", "GST");
    const routes = organizationRoutes(organizationPlugin()).filter(
      (route) => !(ORGANIZATION_OPEN_ROUTES as readonly string[]).includes(route),
    );
    expect(routes).toContain("/organization/accept-invitation");
    expect(routes).toContain("/organization/set-active");
    for (const route of routes) {
      for (const method of ["GET", "POST"] as const) {
        const result = await t.call(`${route}?organizationId=${workspaceId}`, {
          method,
          cookies,
          ...(method === "POST" ? { body: { organizationId: workspaceId } } : {}),
        });
        expect({ route, method, status: result.status }).toEqual({ route, method, status: 404 });
        expect(result.text).not.toContain("@");
      }
    }
  });
});

describe("auth.signup-not-in-allowlist", () => {
  test("fuera de la lista y sin invitación: misma respuesta que un alta real, sin cuenta ni email", async () => {
    const allowed = await t.signUp("ana@foco.test");
    const outsider = await t.signUp("intruso@fuera.test");
    expect(outsider.status).toBe(allowed.status);
    expect(outsider.status).toBe(200);
    // Byte a byte: un acuse neutro, sin id, fechas ni datos de la cuenta.
    expect(outsider.text).toBe(allowed.text);
    expect(allowed.body).toEqual({ status: true });
    // La cookie del alta depende solo del email enviado, no de si la cuenta existe: se comparan nombres.
    expect(cookieNames(outsider.cookies)).toEqual(cookieNames(allowed.cookies));
    expect(await userCount("intruso@fuera.test")).toBe(0);
    expect(t.mails.some((mail) => mail.to === "intruso@fuera.test")).toBe(false);
  });

  test("con invitación caducada: no se crea; con invitación vigente: sí", async () => {
    const [inviter] = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, "ana@foco.test"));
    const workspaceId = await workspaceWith(inviter!.id, "owner", "INV");
    await invite("caducada@fuera.test", workspaceId, inviter!.id, "-1 hour");
    await invite("vigente@fuera.test", workspaceId, inviter!.id, "7 days");

    const expired = await t.signUp("caducada@fuera.test");
    expect(expired.status).toBe(200);
    expect(await userCount("caducada@fuera.test")).toBe(0);

    const valid = await t.signUp("vigente@fuera.test");
    expect(valid.status).toBe(200);
    expect(await userCount("vigente@fuera.test")).toBe(1);
  });
});

describe("auth.sign-up-no-email-enumeration", () => {
  test("registrar un email existente responde igual que uno nuevo", async () => {
    const fresh = await t.signUp("carla@foco.test", { handle: "carla" });
    const again = await t.signUp("carla@foco.test", { handle: "carla_bis" });
    expect(again.status).toBe(fresh.status);
    expect(again.text).toBe(fresh.text);
    expect(cookieNames(again.cookies)).toEqual(cookieNames(fresh.cookies));
    expect(await userCount("carla@foco.test")).toBe(1);
  });

  test("un handle ocupado se rechaza igual exista o no el email", async () => {
    expect((await t.signUp("hugo@foco.test", { handle: "hugo" })).status).toBe(200);
    const existing = await t.signUp("hugo@foco.test", { handle: "hugo" });
    const unknown = await t.signUp("nuevo@fuera.test", { handle: "hugo" });
    expect(existing.status).toBe(400);
    expect(unknown.status).toBe(existing.status);
    expect(unknown.text).toBe(existing.text);
  });

  test("pedir la recuperación de contraseña responde igual con o sin cuenta", async () => {
    expect((await t.signUp("kike@foco.test")).status).toBe(200);
    const body = (email: string) => ({ email, redirectTo: "/restablecer" });
    const known = await t.call("/request-password-reset", { body: body("kike@foco.test") });
    const unknown = await t.call("/request-password-reset", { body: body("nadie@fuera.test") });
    expect(unknown.status).toBe(known.status);
    expect(unknown.text).toBe(known.text);
    const resets = t.mails.filter((mail) => mail.kind === "reset").map((mail) => mail.to);
    expect(resets).toContain("kike@foco.test");
    expect(resets).not.toContain("nadie@fuera.test");
  });
});

describe("auth.password-policy", () => {
  test.each([
    ["corta", "Corta-123"],
    ["común con números", "Password2024!"],
    ["común en español", "contraseña123456"],
    ["repetida", "qwertyqwerty"],
    ["tramo del teclado", "1234567890123"],
    ["un carácter repetido", "aaaaaaaaaaaaaaaa"],
    ["raíces comunes juntas", "Admin-Welcome-2025"],
    ["de un solo símbolo repetido", "!!!!!!!!!!!!!!"],
    ["común con sustituciones", "P4ssw0rd2024!!"],
  ])("rechaza una contraseña %s", (_case, password) => {
    expect(checkPassword(password)).not.toBeNull();
  });

  test("rechaza la que contiene el handle o el email", () => {
    expect(checkPassword("soy-angelito-del-2025", { handle: "angelito" })).toBe(
      "contains_identity",
    );
    expect(checkPassword("marta.lopez.casa.7", { email: "marta.lopez@x.test" })).toBe(
      "contains_identity",
    );
    // Un handle que normalizado queda en nada no bloquea ninguna contraseña.
    expect(checkPassword(STRONG_PASSWORD, { handle: "___" })).toBeNull();
  });

  test("acepta frases largas poco comunes", () => {
    expect(checkPassword(STRONG_PASSWORD)).toBeNull();
    expect(checkPassword("caballo correcto batería grapa")).toBeNull();
    expect(checkPassword("zq8#Lw2!mP4x")).toBeNull();
  });

  test("el máximo cuenta caracteres: 82 caracteres con emojis (más de 128 unidades UTF-16) valen", async () => {
    const emojis = Array.from({ length: 80 }, (_, index) => String.fromCodePoint(0x1f600 + index));
    const password = `${emojis.join("")}ab`;
    expect(password.length).toBeGreaterThan(128);
    expect((await t.signUp("eva@foco.test", { password, handle: "eva" })).status).toBe(200);
    expect(await userCount("eva@foco.test")).toBe(1);
  });

  test("al restablecer, la contraseña nueva no puede contener el handle de la cuenta", async () => {
    expect((await t.signUp("gala@foco.test")).status).toBe(200);
    const request = await t.call("/request-password-reset", {
      body: { email: "gala@foco.test", redirectTo: "/restablecer" },
    });
    expect(request.status).toBe(200);
    const mail = t.mails.findLast((sent) => sent.kind === "reset" && sent.to === "gala@foco.test");
    const token = resetTokenOf(mail!.url);
    const withHandle = await t.call("/reset-password", {
      body: { token, newPassword: `la-${"gala"}-de-siempre-2025` },
    });
    expect(withHandle.status).toBe(400);
    const strong = await t.call("/reset-password", {
      body: { token, newPassword: NEW_STRONG_PASSWORD },
    });
    expect(strong.status).toBe(200);
  });

  test("por HTTP: alta con contraseña débil → 400 y sin cuenta", async () => {
    const weak = await t.signUp("bea@foco.test", {
      password: "Password2024!",
      handle: "bea_debil",
    });
    expect(weak.status).toBe(400);
    const short = await t.signUp("bea@foco.test", { password: "corta", handle: "bea_corta" });
    expect(short.status).toBe(400);
    expect((await db.select().from(user).where(eq(user.handle, "bea_debil"))).length).toBe(0);
  });
});

describe("auth.signup-password-needs-mailbox", () => {
  test("el enlace del email abre la página de confirmación, no la API: abrirlo no verifica", async () => {
    expect((await t.signUp("olga@foco.test")).status).toBe(200);
    const mail = t.mails.findLast((sent) => sent.kind === "verify" && sent.to === "olga@foco.test");
    const link = new URL(mail!.url);
    expect(link.origin).toBe(APP_URL);
    expect(link.pathname).toBe(VERIFY_PAGE_PATH);
    expect(link.pathname.startsWith(AUTH_BASE_PATH)).toBe(false);
    const [row] = await db
      .select({ verified: user.emailVerified })
      .from(user)
      .where(eq(user.email, "olga@foco.test"));
    expect(row?.verified).toBe(false);
  });

  test("quien abre el enlace en otro navegador entra, pero la contraseña del alta deja de valer", async () => {
    // Alguien registra un email ajeno con una contraseña que conoce.
    const attackerPassword = NEW_STRONG_PASSWORD;
    expect((await t.signUp("ivan@foco.test", { password: attackerPassword })).status).toBe(200);
    // Quien tiene el buzón abre el enlace en su navegador: verifica y entra.
    const ownerCookies = await t.verify("ivan@foco.test", "elsewhere");
    expect(
      ownerCookies.some((cookie) => cookie.includes("session_token=") && !cookie.endsWith("=")),
    ).toBe(true);
    // La contraseña del alta ya no abre la cuenta.
    expect((await t.signIn("ivan@foco.test", attackerPassword)).status).toBe(401);
  });

  test("reenviar el alta desde el navegador del buzón no hace suya la contraseña ajena", async () => {
    const attackerPassword = NEW_STRONG_PASSWORD;
    expect((await t.signUp("lola@foco.test", { password: attackerPassword })).status).toBe(200);
    // El dueño, desde su navegador, vuelve a enviar el formulario (alta simulada) y recibe su cookie.
    const resubmit = await t.signUp("lola@foco.test", { handle: "lola_bis" });
    expect(resubmit.status).toBe(200);
    // Y abre el enlace original en ese navegador.
    await t.verify("lola@foco.test", resubmit.cookies);
    expect((await t.signIn("lola@foco.test", attackerPassword)).status).toBe(401);
  });

  test("enviar el alta dos veces desde el mismo navegador conserva la prueba de la primera", async () => {
    const first = await t.signUp("nora@foco.test");
    expect(first.status).toBe(200);
    const again = await t.call("/sign-up/email", {
      cookies: first.cookies,
      body: {
        name: "Nora",
        email: "nora@foco.test",
        password: NEW_STRONG_PASSWORD,
        handle: "nora_bis",
        timezone: "Europe/Madrid",
      },
    });
    expect(again.status).toBe(200);
    expect(again.cookies).toEqual(first.cookies);
    await t.verify("nora@foco.test", again.cookies);
    expect((await t.signIn("nora@foco.test", STRONG_PASSWORD)).status).toBe(200);
  });

  test("fila 36: con la cookie del alta en la petición, el alta real y la simulada dejan la misma", async () => {
    const email = "yago@foco.test";
    const prior = `${signupCookieName(email)}=${proofValue()}`;
    const real = await t.call("/sign-up/email", {
      cookies: [prior],
      body: signUpBody(email, "yago"),
    });
    const simulated = await t.call("/sign-up/email", {
      cookies: [prior],
      body: signUpBody(email, "yago_bis"),
    });
    expect(real.status).toBe(200);
    expect(await userCount(email)).toBe(1);
    expect(real.cookies).toEqual([prior]);
    expect(simulated.cookies).toEqual(real.cookies);
    await t.verify(email, [prior]);
    expect((await t.signIn(email, STRONG_PASSWORD)).status).toBe(200);
  });

  test("fila 34: dos envíos solapados del mismo formulario dejan la misma prueba", async () => {
    const email = "zoe@foco.test";
    const proof = proofValue();
    const send = (handle: string) =>
      t.call("/sign-up/email", {
        headers: { [SIGNUP_PROOF_HEADER]: proof },
        body: signUpBody(email, handle),
      });
    // Ninguno lleva aún la cookie del otro: el segundo es la respuesta simulada que llega después.
    const first = await send("zoe");
    const second = await send("zoe_bis");
    expect(first.cookies).toEqual([`${signupCookieName(email)}=${proof}`]);
    expect(second.cookies).toEqual(first.cookies);
    await t.verify(email, second.cookies);
    expect((await t.signIn(email, STRONG_PASSWORD)).status).toBe(200);
  });

  test("una prueba propuesta con formato inválido no se usa", async () => {
    const result = await t.call("/sign-up/email", {
      headers: { [SIGNUP_PROOF_HEADER]: "corta" },
      body: signUpBody("tina@foco.test", "tina"),
    });
    expect(result.status).toBe(200);
    const value = result.cookies[0]!.split("=").slice(1).join("=");
    expect(value).toMatch(SIGNUP_PROOF_PATTERN);
  });

  test("fila 34: un alta sin petición (auth.api) se rechaza y no crea la cuenta", async () => {
    await expect(
      t.auth.api.signUpEmail({ body: signUpBody("vera@foco.test", "vera") }),
    ).rejects.toMatchObject({ body: { code: "SIGNUP_NEEDS_BROWSER" } });
    expect(await userCount("vera@foco.test")).toBe(0);
  });

  test("si el dueño restablece la contraseña antes de verificar, verificar no la anula", async () => {
    expect((await t.signUp("mia@foco.test", { password: NEW_STRONG_PASSWORD })).status).toBe(200);
    await t.call("/request-password-reset", {
      body: { email: "mia@foco.test", redirectTo: "/restablecer" },
    });
    const mail = t.mails.findLast((sent) => sent.kind === "reset" && sent.to === "mia@foco.test");
    const token = resetTokenOf(mail!.url);
    const reset = await t.call("/reset-password", {
      body: { token, newPassword: STRONG_PASSWORD },
    });
    expect(reset.status).toBe(200);
    await t.verify("mia@foco.test", "elsewhere");
    expect((await t.signIn("mia@foco.test", STRONG_PASSWORD)).status).toBe(200);
    expect((await t.signIn("mia@foco.test", NEW_STRONG_PASSWORD)).status).toBe(401);
  });

  test("en el navegador del alta, la contraseña elegida sigue valiendo", async () => {
    // `signedIn` registra, abre el enlace con la cookie del alta e inicia sesión con la contraseña;
    // si la contraseña se hubiera anulado, el inicio de sesión fallaría.
    expect((await t.signedIn("juan@foco.test")).length).toBeGreaterThan(0);
  });
});

describe("auth.unverified-cannot-act", () => {
  test("sin verificar no hay sesión: no puede elegir workspace, crear ni aceptar invitaciones", async () => {
    const email = "fina@foco.test";
    expect((await t.signUp(email)).status).toBe(200);
    const signIn = await t.signIn(email);
    expect(signIn.status).toBe(403);
    expect(
      signIn.cookies.filter((cookie) => cookie.includes("session_token=") && !cookie.endsWith("=")),
    ).toEqual([]);
    // Entrar sin verificar reenvía el enlace, pero no más de uno por minuto entre todas las vías.
    const verifyMails = () => t.mails.filter((mail) => mail.to === email && mail.kind === "verify");
    expect(verifyMails()).toHaveLength(1);
    await t.signIn(email);
    await t.call("/send-verification-email", { body: { email } });
    expect(verifyMails()).toHaveLength(1);

    const [row] = await db.select({ id: user.id }).from(user).where(eq(user.email, email));
    await workspaceWith(row!.id, "member", "UNV");
    for (const route of [
      "/organization/create",
      "/organization/accept-invitation",
      "/organization/set-active",
    ]) {
      expect(
        (await t.call(route, { body: { name: "X", slug: "x", invitationId: "y" } })).status,
      ).toBe(404);
    }

    // Tras verificar, entra.
    await t.verify(email);
    expect((await t.signIn(email)).status).toBe(200);
  });
});

describe("auth.rate-limit-sign-in", () => {
  const attempts = 50;

  test("por IP: 50 intentos con emails distintos desde la misma IP → 429 tras el límite", async () => {
    const ip = freshIp();
    const statuses: number[] = [];
    for (let index = 0; index < attempts; index++) {
      statuses.push((await t.signIn(`ip${index}@fuera.test`, "contraseña-equivocada", ip)).status);
    }
    const max = RATE_LIMITS.credentialsPerIp.max;
    expect(statuses.slice(0, max).every((status) => status === 401)).toBe(true);
    expect(statuses.slice(max).every((status) => status === 429)).toBe(true);
  });

  test("por IP: a un ritmo menor que el límite no se bloquea nunca", async () => {
    // Una oficina tras una sola IP: un intento cada 7 s, unos 8 por minuto, durante varios minutos.
    const ip = freshIp();
    const start = Date.now();
    const statuses: number[] = [];
    try {
      for (let i = 0; i < 25; i++) {
        setSystemTime(start + i * 7_000);
        statuses.push(
          (await t.signIn(`oficina${i}@fuera.test`, "contraseña-equivocada", ip)).status,
        );
      }
    } finally {
      setSystemTime();
    }
    expect(statuses.every((status) => status === 401)).toBe(true);
  });

  test("por email: 50 intentos contra el mismo email desde IPs distintas → 429 tras el límite", async () => {
    const statuses: number[] = [];
    for (let index = 0; index < attempts; index++) {
      statuses.push((await t.signIn("ana@foco.test", "contraseña-equivocada")).status);
    }
    const max = RATE_LIMITS.signInPerEmail.points;
    expect(statuses.slice(0, max).every((status) => status === 401 || status === 403)).toBe(true);
    expect(statuses.slice(max).every((status) => status === 429)).toBe(true);
    // El límite es del email, no de la IP: con la contraseña buena también se bloquea.
    expect((await t.signIn("ana@foco.test", STRONG_PASSWORD)).status).toBe(429);
    // Y no se cruza con otros emails.
    expect((await t.signIn("otro@fuera.test", "contraseña-equivocada")).status).toBe(401);
  });
});

describe("la cuenta", () => {
  // Dora, verificada; y una cuenta ajena con su propio workspace, escrita directamente.
  let doraReady: Promise<unknown> | undefined;
  const ensureDora = () => (doraReady ??= t.signedIn("dora@foco.test"));
  const doraId = async () => {
    const [row] = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, "dora@foco.test"));
    return row!.id;
  };

  test("sanitizeAuthLog quita URLs con tokens, emails y cadenas largas", () => {
    const fakeToken = "Ab9x".repeat(6);
    const url = `https://foco.test/api/auth/reset-password/${fakeToken}?x=1`;
    const clean = sanitizeAuthLog(`Invalid callbackURL: ${url} for ana@foco.test, t=${fakeToken}`);
    expect(clean).not.toContain(fakeToken);
    expect(clean).not.toContain("ana@foco.test");
    expect(clean).toContain("Invalid callbackURL");
  });

  test("update-user valida el handle y la zona horaria como el registro", async () => {
    await ensureDora();
    const cookies = (await t.signIn("dora@foco.test")).cookies;
    const update = (body: unknown) => t.call("/update-user", { body, cookies });
    expect((await update({ timezone: "Marte/Olympus" })).status).toBe(400);
    expect((await update({ timezone: "+01:00" })).status).toBe(400);
    expect((await update({ timezone: "Asia/Calcutta" })).status).toBe(200);
    expect((await update({ handle: "Con Mayúsculas" })).status).toBe(400);
    expect((await update({ timezone: "America/Mexico_City" })).status).toBe(200);
  });

  test("una sesión revocada no edita la cuenta aunque su cookie cacheada siga vigente", async () => {
    await ensureDora();
    const dora = { id: await doraId() };
    const cookies = (await t.signIn("dora@foco.test")).cookies;
    expect((await t.call("/update-user", { body: { name: "Dora" }, cookies })).status).toBe(200);
    await db.delete(session).where(eq(session.userId, dora.id));
    expect((await t.call("/update-user", { body: { name: "Intrusa" }, cookies })).status).toBe(401);
    expect((await t.call("/list-sessions", { method: "GET", cookies })).status).toBe(401);
    const [row] = await db.select({ name: user.name }).from(user).where(eq(user.id, dora.id));
    expect(row?.name).toBe("Dora");
  });
});

describe("auth.verify-email-same-origin", () => {
  test("una petición de otro sitio (o sin navegador) no verifica ni abre sesión", async () => {
    expect((await t.signUp("pepa@foco.test")).status).toBe(200);
    const mail = t.mails.findLast((sent) => sent.kind === "verify" && sent.to === "pepa@foco.test");
    const token = new URL(mail!.url).searchParams.get("token")!;
    for (const site of ["cross-site", "same-site", "none", undefined]) {
      const result = await t.call(`/verify-email?token=${encodeURIComponent(token)}`, {
        ...(site === undefined ? {} : { headers: { "sec-fetch-site": site } }),
      });
      expect({ site, status: result.status }).toEqual({ site, status: 403 });
      expect(result.cookies.filter((cookie) => cookie.includes("session_token="))).toEqual([]);
    }
    const [row] = await db
      .select({ verified: user.emailVerified })
      .from(user)
      .where(eq(user.email, "pepa@foco.test"));
    expect(row?.verified).toBe(false);
    await t.verify("pepa@foco.test");
    expect((await t.signIn("pepa@foco.test")).status).toBe(200);
  });
});

describe("auth.password-change-closes-sessions", () => {
  const quiqueId = async () => {
    const [row] = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, "quique@foco.test"));
    return row!.id;
  };

  test("una sesión autenticada antes del último cambio de contraseña no nace (trigger)", async () => {
    await t.signedIn("quique@foco.test");
    const id = await quiqueId();
    await db.execute(sql`UPDATE account SET password = password || '' WHERE user_id = ${id}`);
    await db.execute(sql`UPDATE account SET password = 'otro-hash' WHERE user_id = ${id}`);
    const failure = await pgFailure(() =>
      db.execute(sql`INSERT INTO session (expires_at, token, user_id, authenticated_at)
        VALUES (now() + interval '1 day', 'carrera', ${id}, now() - interval '1 minute')`),
    );
    expect(failure?.code).toBe("28000");
  });

  test("cambiar la contraseña borra las sesiones autenticadas antes (también las recién creadas)", async () => {
    const id = await quiqueId();
    await db.execute(sql`INSERT INTO session (expires_at, token, user_id)
      VALUES (now() + interval '1 day', 'previa', ${id})`);
    await db.execute(sql`UPDATE account SET password = 'hash-nuevo' WHERE user_id = ${id}`);
    const left = await db
      .select({ token: session.token })
      .from(session)
      .where(eq(session.userId, id));
    expect(left.map((row) => row.token)).not.toContain("previa");
  });

  test("por HTTP: quien cambia su contraseña sigue dentro y las demás sesiones se cierran", async () => {
    await db.execute(sql`UPDATE account SET password = NULL WHERE user_id = ${await quiqueId()}`);
    // Contraseña conocida otra vez por el camino normal: recuperar.
    await t.call("/request-password-reset", {
      body: { email: "quique@foco.test", redirectTo: "/restablecer" },
    });
    const mail = t.mails.findLast(
      (sent) => sent.kind === "reset" && sent.to === "quique@foco.test",
    );
    const token = resetTokenOf(mail!.url);
    expect(
      (await t.call("/reset-password", { body: { token, newPassword: STRONG_PASSWORD } })).status,
    ).toBe(200);

    const other = (await t.signIn("quique@foco.test")).cookies;
    const mine = (await t.signIn("quique@foco.test")).cookies;
    const changed = await t.call("/change-password", {
      body: { currentPassword: STRONG_PASSWORD, newPassword: NEW_STRONG_PASSWORD },
      cookies: mine,
    });
    expect(changed.status).toBe(200);
    const merged = [
      ...mine.filter((c) => !changed.cookies.some((n) => n.split("=")[0] === c.split("=")[0])),
      ...changed.cookies,
    ];
    expect((await t.call("/list-sessions", { method: "GET", cookies: merged })).status).toBe(200);
    expect((await t.call("/list-sessions", { method: "GET", cookies: other })).status).toBe(401);
  });

  test("auth.stale-read-keeps-session-cookie: leer con una sesión ya cerrada no borra la cookie de la nueva", async () => {
    const own = createTestAuth(db, ["vieja@foco.test"]);
    const old = await own.signedIn("vieja@foco.test");
    const changed = await own.call("/change-password", {
      body: { currentPassword: STRONG_PASSWORD, newPassword: NEW_STRONG_PASSWORD },
      cookies: old,
    });
    expect(changed.status).toBe(200);
    const written = (headers: Headers, name: string) =>
      headers.getSetCookie().filter((cookie) => cookie.startsWith(`better-auth.${name}=`));
    expect(written(changed.headers, "session_token").filter((c) => /max-age=0/i.test(c))).toEqual(
      [],
    );

    // Salieron con la cookie vieja (otra pestaña, el tiempo real) y contestan después del cambio: un
    // borrado aquí dejaría fuera a quien acaba de cambiar su contraseña.
    const token = old.filter((cookie) => cookie.startsWith("better-auth.session_token="));
    expect(token).toHaveLength(1);
    const read = await own.call("/get-session?disableCookieCache=true", { cookies: old });
    expect(read.body).toBeNull();
    expect(written(read.headers, "session_token")).toEqual([]);
    // La copia de los datos sí se borra: la sesión nueva la vuelve a escribir.
    expect(written(read.headers, "session_data").join()).toMatch(/max-age=0/i);
    const listed = await own.call("/list-sessions", { method: "GET", cookies: old });
    expect([listed.status, written(listed.headers, "session_token")]).toEqual([401, []]);
    // Así lee la sesión la API.
    const api = await own.auth.api.getSession({
      headers: new Headers({ cookie: token.join("; ") }),
      query: { disableCookieCache: true },
      returnHeaders: true,
    });
    expect([api.response, written(api.headers, "session_token")]).toEqual([null, []]);
    // Cerrar la sesión es lo único que la borra.
    const out = await own.call("/sign-out", { body: {}, cookies: old });
    expect(written(out.headers, "session_token").join()).toMatch(/max-age=0/i);
  });

  test("auth.list-sessions-without-tokens: lista las sesiones sin el token de ninguna", async () => {
    // Una instancia y una cuenta propias: no depende de los tests anteriores.
    const own = createTestAuth(db, ["sesiones@foco.test"]);
    const cookies = await own.signedIn("sesiones@foco.test");
    expect((await own.signIn("sesiones@foco.test")).status).toBe(200);
    const listed = await own.call("/list-sessions", { method: "GET", cookies });
    expect(listed.status).toBe(200);
    const sessions = listed.body as Record<string, unknown>[];
    expect(sessions.length).toBeGreaterThanOrEqual(2);
    for (const session of sessions) expect(Object.keys(session)).not.toContain("token");
    expect(JSON.stringify(sessions)).not.toMatch(/"token"/);
  });

  test("auth.name-without-controls: un nombre con ANSI, NUL, salto o marcas bidi no entra", async () => {
    const own = createTestAuth(db, ["nombres@foco.test", "nombres-alta@foco.test"]);
    const cookies = await own.signedIn("nombres@foco.test");
    for (const name of [
      "\u001b[31mRoja\u001b[0m",
      "Nu\u0000la",
      "Dos\nlíneas",
      "beto\u202Eevil",
      "a\u2066b",
      "a\u200Fb",
      "a\u200Eb",
      "a\u061Cb",
    ]) {
      expect((await own.call("/update-user", { body: { name }, cookies })).status).toBe(400);
      // Nada guardado: el nombre sigue siendo el del alta.
      const [stored] = await db
        .select({ name: user.name })
        .from(user)
        .where(eq(user.email, "nombres@foco.test"));
      expect(stored?.name).toBe("Persona de prueba");
    }
    // Al registrarse, igual: 400 y ninguna cuenta (con un email de la lista y lo demás válido).
    for (const name of ["sara\u202Eevil", "\tSara", "Sara\u2028"]) {
      expect((await own.signUp("nombres-alta@foco.test", { name })).status).toBe(400);
    }
    expect(await db.select().from(user).where(eq(user.email, "nombres-alta@foco.test"))).toEqual(
      [],
    );
    // Con un nombre válido, la misma alta sí entra: el 400 venía del nombre.
    expect((await own.signUp("nombres-alta@foco.test", { name: "Sara" })).status).toBe(200);
  });

  test("un nombre de más de 100 caracteres no entra en la cuenta", async () => {
    const cookies = (await t.signIn("quique@foco.test", NEW_STRONG_PASSWORD)).cookies;
    const update = await t.call("/update-user", { body: { name: "n".repeat(101) }, cookies });
    expect(update.status).toBe(400);
  });

  test("nombre nulo o avatar que no es una URL https ASCII: 400; uno válido o quitarlo, sí", async () => {
    const cookies = (await t.signIn("quique@foco.test", NEW_STRONG_PASSWORD)).cookies;
    const update = (body: unknown) => t.call("/update-user", { body, cookies });
    for (const body of [
      { name: null },
      { image: "http://foco.test/a.png" },
      { image: "javascript:alert(1)" },
      { image: "https://ejemplo.com/ñandú.png" },
      { image: `https://ejemplo.com/${"\u00e9".repeat(10)}` },
      { image: "https://user:pass@ejemplo.com/a.png" },
      { image: "https://ejemplo.com/a b.png" },
      { image: 42 },
    ]) {
      expect((await update(body)).status).toBe(400);
    }
    expect((await update({ image: "https://ejemplo.com/avatar.png?v=2" })).status).toBe(200);
    expect((await update({ image: null })).status).toBe(200);
  });

  test("un cambio de contraseña que leyó una credencial ya superada no se escribe", async () => {
    const id = await quiqueId();
    const [before] = await db
      .select({ changedAt: account.passwordChangedAt })
      .from(account)
      .where(eq(account.userId, id));
    // Un restablecimiento llega entre la comprobación y la escritura del cambio.
    await db
      .update(account)
      .set({ password: "hash-del-restablecimiento" })
      .where(eq(account.userId, id));
    const failure = await pgFailure(() =>
      db
        .update(account)
        .set({ password: "hash-del-cambio", passwordChangedAt: before!.changedAt })
        .where(eq(account.userId, id)),
    );
    expect(failure?.code).toBe("40001");
    const [after] = await db
      .select({ password: account.password })
      .from(account)
      .where(eq(account.userId, id));
    expect(after?.password).toBe("hash-del-restablecimiento");
  });
});

describe("envíos fallidos", () => {
  test("un email de recuperación que falla se registra sin detalles y no queda sin capturar", async () => {
    const lines: string[] = [];
    const log = pino({ level: "error" }, { write: (line: string) => void lines.push(line) });
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => void unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);
    try {
      const failing = createTestAuth(db, undefined, {
        log,
        mailer: {
          resetPassword: async () => {
            throw new Error("proveedor caído para rita@foco.test");
          },
        },
      });
      expect((await failing.signUp("rita@foco.test")).status).toBe(200);
      await failing.verify("rita@foco.test");
      const reset = await failing.call("/request-password-reset", {
        body: { email: "rita@foco.test", redirectTo: "/restablecer" },
      });
      expect(reset.status).toBe(200);
      for (let i = 0; i < 50 && lines.length === 0; i++) await Bun.sleep(10);
      expect(unhandled).toEqual([]);
      expect(lines.join("")).toContain("background task");
      expect(lines.join("")).not.toContain("rita@foco.test");
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });
});

describe("vuelta a la invitación tras verificar (FLUJO §1, D38)", () => {
  const id = "0190a000-0000-7000-8000-0000000000ab";
  const emails = [
    ...Array.from({ length: 7 }, (_, i) => `vuelta${i}@foco.test`),
    "vuelta-sin@foco.test",
  ];
  const returnOf = (url: string) => new URL(url).searchParams.get("volver");

  test("el enlace lleva la invitación solo si el alta vino de su página, exacta", async () => {
    // Una instancia propia, con estos emails en la lista permitida (la base ya existe aquí).
    const t = createTestAuth(db, emails);
    const lastVerify = (email: string) =>
      t.mails.findLast((mail) => mail.kind === "verify" && mail.to === email)!;
    const cases: [string, string | null][] = [
      [`/invitacion/${id}`, `/invitacion/${id}`],
      [`/invitacion/${id.toUpperCase()}`, null],
      [`/invitacion/${id}?x=1`, null],
      [`//malo.test/invitacion/${id}`, null],
      [`https://foco.test/invitacion/${id}`, null],
      ["/w/nuevo", null],
      ["/invitacion/no-es-un-uuid", null],
    ];
    for (const [index, [callbackURL, expected]] of cases.entries()) {
      const email = `vuelta${index}@foco.test`;
      await t.signUp(email, { callbackURL });
      const mail = lastVerify(email);
      // Un callbackURL que Better Auth no acepta corta el alta (sin email): tampoco hay vuelta.
      if (mail === undefined) {
        expect(expected).toBeNull();
        continue;
      }
      expect({ callbackURL, back: returnOf(mail.url) }).toEqual({ callbackURL, back: expected });
      expect(mail.url).toContain("/verificar?token=");
    }
    // Sin callbackURL, sin vuelta; y el reenvío también la conserva.
    await t.signUp("vuelta-sin@foco.test");
    expect(returnOf(lastVerify("vuelta-sin@foco.test").url)).toBeNull();
    await t.call("/send-verification-email", {
      body: { email: "vuelta0@foco.test", callbackURL: `/invitacion/${id}` },
      ip: freshIp(),
    });
    expect(returnOf(lastVerify("vuelta0@foco.test").url)).toBe(`/invitacion/${id}`);
  });
});

describe("auth.handle-available-rate-limited", () => {
  const check = (handle: string, ip?: string) =>
    t.call(`${HANDLE_AVAILABLE_PATH}?handle=${encodeURIComponent(handle)}`, {
      ...(ip === undefined ? {} : { ip }),
    });

  test("dice si un handle está libre o en uso, sin nada más de la cuenta", async () => {
    await t.signUp("ana@foco.test");
    const [existing] = await db
      .select({ handle: user.handle, email: user.email })
      .from(user)
      .where(eq(user.email, "ana@foco.test"));
    const taken = await check(existing!.handle);
    expect(taken.status).toBe(200);
    expect(taken.body).toEqual({ available: false });
    expect(taken.text).not.toContain(existing!.email);
    expect((await check("nadie_lo_tiene_9")).body).toEqual({ available: true });
  });

  test("un handle con otra forma (mayúsculas, corto, símbolos) es 400 sin consultar", async () => {
    for (const handle of ["Quique", "ab", "con-guion", "a".repeat(31), "", "x' OR '1'='1"]) {
      expect((await check(handle)).status).toBe(400);
    }
    expect((await t.call(HANDLE_AVAILABLE_PATH)).status).toBe(400);
  });

  test("por IP: más consultas de las permitidas en un minuto → 429", async () => {
    const ip = freshIp();
    const max = RATE_LIMITS.handleChecksPerIp.max;
    const statuses: number[] = [];
    for (let index = 0; index < max + 5; index++) {
      statuses.push((await check(`libre_${index}`, ip)).status);
    }
    expect(statuses.slice(0, max).every((status) => status === 200)).toBe(true);
    expect(statuses.slice(max).every((status) => status === 429)).toBe(true);
    // Otra IP no comparte el contador.
    expect((await check("libre_otra_ip")).status).toBe(200);
  });

  test("solo GET: un POST no existe", async () => {
    const response = await t.call(HANDLE_AVAILABLE_PATH, { body: { handle: "libre_post" } });
    expect([404, 405]).toContain(response.status);
  });
});

describe("auth.password-reset-signs-in-only-verified", () => {
  const requestReset = async (email: string) => {
    expect((await t.call("/request-password-reset", { body: { email } })).status).toBe(200);
    const mail = t.mails.findLast((sent) => sent.kind === "reset" && sent.to === email);
    return mail!.url;
  };
  const sessionsOf = async (email: string) => {
    const [row] = await db.select({ id: user.id }).from(user).where(eq(user.email, email));
    return db.select({ token: session.token }).from(session).where(eq(session.userId, row!.id));
  };

  test("el enlace lleva a la página /recuperar de la web, no a la API", async () => {
    expect((await t.signUp("teo@foco.test")).status).toBe(200);
    const link = new URL(await requestReset("teo@foco.test"));
    expect(link.origin).toBe(APP_URL);
    expect(link.pathname).toBe(RESET_PAGE_PATH);
    expect([...link.searchParams.keys()]).toEqual(["token"]);
  });

  test("verificada: cierra las demás sesiones y entra con una nueva", async () => {
    const before = await t.signedIn("ursula@foco.test");
    const token = resetTokenOf(await requestReset("ursula@foco.test"));
    const reset = await t.call("/reset-password", {
      body: { token, newPassword: NEW_STRONG_PASSWORD },
    });
    expect(reset.status).toBe(200);
    expect(reset.body).toEqual({ status: true, signedIn: true });
    // Sin la cookie cacheada: la primera lectura de la sesión va a la base.
    const cache = reset.headers.getSetCookie().filter((cookie) => cookie.includes("session_data="));
    expect(cache.length).toBeGreaterThan(0);
    expect(/max-age=0/i.test(cache.at(-1)!)).toBe(true);
    const left = await sessionsOf("ursula@foco.test");
    expect(left).toHaveLength(1);
    expect(reset.cookies.join(";")).toContain(left[0]!.token);
    // La sesión nueva vale; la anterior, no.
    const now = await t.call("/get-session?disableCookieCache=true", { cookies: reset.cookies });
    expect((now.body as { user: { email: string } }).user.email).toBe("ursula@foco.test");
    const old = await t.call("/get-session?disableCookieCache=true", { cookies: before });
    expect(old.body).toBeNull();
  });

  test("sin verificar: cambia la contraseña pero no abre sesión (entrar sigue pidiendo verificar)", async () => {
    expect((await t.signUp("vito@foco.test")).status).toBe(200);
    const token = resetTokenOf(await requestReset("vito@foco.test"));
    const reset = await t.call("/reset-password", {
      body: { token, newPassword: NEW_STRONG_PASSWORD },
    });
    expect(reset.status).toBe(200);
    expect(reset.body).toEqual({ status: true, signedIn: false });
    expect(reset.cookies.filter((cookie) => cookie.includes("session_token="))).toEqual([]);
    expect(await sessionsOf("vito@foco.test")).toEqual([]);
    expect((await t.signIn("vito@foco.test", NEW_STRONG_PASSWORD)).status).toBe(403);
  });

  test("un enlace caducado sin usar no cambia la contraseña ni abre sesión", async () => {
    await t.signedIn("wanda@foco.test");
    const token = resetTokenOf(await requestReset("wanda@foco.test"));
    await db
      .update(verification)
      .set({ expiresAt: sql`now() - interval '1 minute'` })
      .where(eq(verification.identifier, `reset-password:${token}`));
    const reset = await t.call("/reset-password", {
      body: { token, newPassword: "otra-clave-larga-del-todo-31" },
    });
    expect(reset.status).toBe(400);
    expect(reset.cookies.filter((cookie) => cookie.includes("session_token="))).toEqual([]);
    expect((await t.signIn("wanda@foco.test", "otra-clave-larga-del-todo-31")).status).toBe(401);
  });

  test("un token inválido o ya usado no abre sesión", async () => {
    await t.signedIn("xena@foco.test");
    const token = resetTokenOf(await requestReset("xena@foco.test"));
    const first = await t.call("/reset-password", {
      body: { token, newPassword: STRONG_PASSWORD },
    });
    expect(first.status).toBe(200);
    for (const bad of [token, `${token}x`]) {
      const again = await t.call("/reset-password", {
        body: { token: bad, newPassword: NEW_STRONG_PASSWORD },
      });
      expect(again.status).toBe(400);
      expect(again.cookies.filter((cookie) => cookie.includes("session_token="))).toEqual([]);
    }
  });
});

describe("auth.password-reset-revokes-tokens", () => {
  const issue = async (email: string) => {
    const [row] = await db.select({ id: user.id }).from(user).where(eq(user.email, email));
    return issueToken(db, {
      actor: sessionActor(row!.id),
      name: "CLI",
      scopes: ["read"],
      expiresInDays: null,
    });
  };

  test("restablecerla revoca los tokens de esa cuenta y de ninguna otra", async () => {
    await t.signedIn("berta@foco.test");
    await t.signedIn("ciro@foco.test");
    const [mine, second, other] = [
      await issue("berta@foco.test"),
      await issue("berta@foco.test"),
      await issue("ciro@foco.test"),
    ];
    expect(await verifyToken(db, mine.value)).not.toBeNull();
    expect(await resetPassword(t, "berta@foco.test")).toBe(200);
    expect(await verifyToken(db, mine.value)).toBeNull();
    expect(await verifyToken(db, second.value)).toBeNull();
    expect(await verifyToken(db, other.value)).not.toBeNull();
    // La marca del restablecimiento no se queda: la hora del cambio es la de verdad.
    const [credential] = await db
      .select({ recent: sql<boolean>`${account.passwordChangedAt} > now() - interval '1 minute'` })
      .from(account)
      .innerJoin(user, eq(user.id, account.userId))
      .where(eq(user.email, "berta@foco.test"));
    expect(credential?.recent).toBe(true);
    // Un token nuevo, creado ya con la contraseña nueva, vale.
    expect(await verifyToken(db, (await issue("berta@foco.test")).value)).not.toBeNull();
  });

  test("cambiarla desde la cuenta, con la actual, no los revoca", async () => {
    const cookies = await t.signedIn("delia@foco.test");
    const { value } = await issue("delia@foco.test");
    const changed = await t.call("/change-password", {
      body: { currentPassword: STRONG_PASSWORD, newPassword: NEW_STRONG_PASSWORD },
      cookies,
    });
    expect(changed.status).toBe(200);
    expect(await verifyToken(db, value)).not.toBeNull();
  });
});

describe("auth.reset-superseded-only-if-changed", () => {
  test("si otra sesión cierra la recién creada, no entra pero no dice que cambiaron la contraseña", async () => {
    await t.signedIn("elio@foco.test");
    await t.call("/request-password-reset", { body: { email: "elio@foco.test" } });
    const mail = t.mails.findLast((sent) => sent.kind === "reset" && sent.to === "elio@foco.test");
    // La sesión del restablecimiento desaparece nada más nacer, antes de atarla a su contraseña.
    await db.execute(sql`
      CREATE FUNCTION close_new_session() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN DELETE FROM session WHERE id = NEW.id; RETURN NULL; END $$`);
    await db.execute(sql`CREATE TRIGGER close_new_session AFTER INSERT ON session
                         FOR EACH ROW EXECUTE FUNCTION close_new_session()`);
    try {
      const reset = await t.call("/reset-password", {
        body: { token: resetTokenOf(mail!.url), newPassword: NEW_STRONG_PASSWORD },
      });
      expect(reset.status).toBe(200);
      expect(reset.body).toEqual({ status: true, signedIn: false });
    } finally {
      await db.execute(sql`DROP TRIGGER close_new_session ON session`);
      await db.execute(sql`DROP FUNCTION close_new_session()`);
    }
    // La contraseña elegida es la vigente.
    expect((await t.signIn("elio@foco.test", NEW_STRONG_PASSWORD)).status).toBe(200);
  });
});

describe("newSignupProof", () => {
  test("da pruebas con el formato que acepta el alta, distintas cada vez", () => {
    const proofs = new Set(Array.from({ length: 50 }, () => newSignupProof()));
    expect(proofs.size).toBe(50);
    for (const proof of proofs) expect(proof).toMatch(SIGNUP_PROOF_PATTERN);
  });
});
