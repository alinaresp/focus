// Better Auth de tests: la instancia real de `createAuth` sobre PGlite, con un buzón en memoria y un
// cliente HTTP que llama a `auth.handler` como lo haría el navegador (origen, IP y cookies).
import pino from "pino";
import {
  createAuth,
  AUTH_BASE_PATH,
  type AccountMailer,
  type AuthDeps,
} from "../src/auth/better-auth";
import type { Db } from "../src/db/client";

export const APP_URL = "http://foco.test";
/** Token del enlace de recuperación: la página `/recuperar?token=…` de la web. */
export function resetTokenOf(url: string): string {
  const token = new URL(url).searchParams.get("token");
  if (token === null) throw new Error(`enlace de recuperación sin token: ${url}`);
  return token;
}

export const SIGNUP_EMAILS = [
  "ana@foco.test",
  "bea@foco.test",
  "carla@foco.test",
  "dora@foco.test",
  "eva@foco.test",
  "fina@foco.test",
  "gala@foco.test",
  "hugo@foco.test",
  "ivan@foco.test",
  "juan@foco.test",
  "kike@foco.test",
  "lola@foco.test",
  "mia@foco.test",
  "nora@foco.test",
  "olga@foco.test",
  "pepa@foco.test",
  "quique@foco.test",
  "rita@foco.test",
  "sara@foco.test",
  "teo@foco.test",
  "ursula@foco.test",
  "vito@foco.test",
  "wanda@foco.test",
  "xena@foco.test",
  "yago@foco.test",
  "zoe@foco.test",
  "vera@foco.test",
  "berta@foco.test",
  "ciro@foco.test",
  "delia@foco.test",
  "elio@foco.test",
] as const;
export const STRONG_PASSWORD = "lámpara-verde-junto-al-río-7";
/** Otra contraseña fuerte, para cambiarla. */
export const NEW_STRONG_PASSWORD = ["tejado", "azul", "sobre", "la", "colina", "9"].join("-");

export interface SentMail {
  kind: "verify" | "reset";
  to: string;
  url: string;
}

let ipCounter = 0;
/** IP nueva por petición, salvo que el test fije una: así los límites por IP no se cruzan. */
export const freshIp = () => {
  ipCounter += 1;
  return `10.${(ipCounter >> 16) & 255}.${(ipCounter >> 8) & 255}.${ipCounter & 255}`;
};

export interface Call {
  status: number;
  body: unknown;
  text: string;
  cookies: string[];
  headers: Headers;
}

export function createTestAuth(
  db: Db,
  signupEmails: readonly string[] = SIGNUP_EMAILS,
  overrides: {
    mailer?: Partial<AccountMailer>;
    log?: pino.Logger;
    testHooks?: AuthDeps["testHooks"];
  } = {},
) {
  const mails: SentMail[] = [];
  /** Cookies del alta por email: el enlace se abre "en el mismo navegador" que se registró. */
  const signupCookies = new Map<string, string[]>();
  const mailer: AccountMailer = {
    verifyEmail: async ({ to, url }) => void mails.push({ kind: "verify", to, url }),
    resetPassword: async ({ to, url }) => void mails.push({ kind: "reset", to, url }),
    ...overrides.mailer,
  };
  const auth = createAuth({
    db,
    secret: "secreto-de-tests-con-mas-de-32-caracteres",
    appUrl: APP_URL,
    signupEmails,
    mailer,
    log: overrides.log ?? pino({ level: "silent" }),
    ...(overrides.testHooks === undefined ? {} : { testHooks: overrides.testHooks }),
  });

  async function call(
    path: string,
    options: {
      method?: "GET" | "POST";
      body?: unknown;
      cookies?: string[];
      ip?: string;
      headers?: Record<string, string>;
    } = {},
  ): Promise<Call> {
    const method = options.method ?? (options.body === undefined ? "GET" : "POST");
    const url = path.startsWith("http") ? path : `${APP_URL}${AUTH_BASE_PATH}${path}`;
    const headers = new Headers({ origin: APP_URL, "x-forwarded-for": options.ip ?? freshIp() });
    if (options.cookies !== undefined && options.cookies.length > 0) {
      headers.set("cookie", options.cookies.join("; "));
    }
    if (method === "POST") headers.set("content-type", "application/json");
    for (const [key, value] of Object.entries(options.headers ?? {})) headers.set(key, value);
    const response = await auth.handler(
      new Request(url, {
        method,
        headers,
        ...(method === "POST" ? { body: JSON.stringify(options.body ?? {}) } : {}),
      }),
    );
    const text = await response.text();
    let body: unknown;
    try {
      body = text === "" ? null : JSON.parse(text);
    } catch {
      body = text;
    }
    const cookies = response.headers.getSetCookie().map((cookie) => cookie.split(";")[0] ?? "");
    return { status: response.status, body, text, cookies, headers: response.headers };
  }

  const signUp = async (email: string, extra: Record<string, unknown> = {}) => {
    const result = await call("/sign-up/email", {
      body: {
        name: "Persona de prueba",
        email,
        password: STRONG_PASSWORD,
        handle: email.split("@")[0]!.replace(/[^a-z0-9_]/g, "_"),
        timezone: "Europe/Madrid",
        ...extra,
      },
    });
    if (result.status === 200) signupCookies.set(email.toLowerCase(), result.cookies);
    return result;
  };

  /**
   * Abre el último enlace de verificación enviado a `email`; devuelve las cookies de la sesión. Por
   * defecto, en el navegador del alta (con su cookie); `elsewhere` lo abre en otro.
   */
  async function verify(
    email: string,
    browser: "signup" | "elsewhere" | string[] = "signup",
  ): Promise<string[]> {
    const mail = mails.findLast((sent) => sent.kind === "verify" && sent.to === email);
    if (mail === undefined) throw new Error(`no hay enlace de verificación para ${email}`);
    const cookies =
      browser === "signup"
        ? (signupCookies.get(email.toLowerCase()) ?? [])
        : browser === "elsewhere"
          ? []
          : browser;
    // Lo que hace el botón de la página de verificación: llamar a la API con el token del enlace.
    const token = new URL(mail.url).searchParams.get("token") ?? "";
    const result = await call(`/verify-email?token=${encodeURIComponent(token)}`, {
      cookies,
      headers: { "sec-fetch-site": "same-origin" },
    });
    if (result.status >= 400)
      throw new Error(`verificación fallida: ${result.status} ${result.text}`);
    return result.cookies;
  }

  const signIn = (email: string, password: string = STRONG_PASSWORD, ip?: string) =>
    call("/sign-in/email", { body: { email, password }, ...(ip === undefined ? {} : { ip }) });

  /** Registra, verifica e inicia sesión; devuelve las cookies de la sesión. */
  async function signedIn(email: string): Promise<string[]> {
    const signUpResult = await signUp(email);
    if (signUpResult.status !== 200) throw new Error(`registro fallido: ${signUpResult.text}`);
    await verify(email);
    const result = await signIn(email);
    if (result.status !== 200) throw new Error(`inicio de sesión fallido: ${result.text}`);
    return result.cookies;
  }

  return { auth, mails, call, signUp, verify, signIn, signedIn };
}

/** Restablece la contraseña con el enlace del buzón, como quien la olvidó. Devuelve el estado HTTP. */
export async function resetPassword(
  t: ReturnType<typeof createTestAuth>,
  email: string,
  newPassword: string = NEW_STRONG_PASSWORD,
): Promise<number> {
  await t.call("/request-password-reset", { body: { email } });
  const mail = t.mails.findLast((sent) => sent.kind === "reset" && sent.to === email);
  if (mail === undefined) throw new Error(`sin email de recuperación para ${email}`);
  const token = resetTokenOf(mail.url);
  return (await t.call("/reset-password", { body: { token, newPassword } })).status;
}
