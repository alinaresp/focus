// Cómo sale un email ya renderizado: por Resend o, fuera de producción y sin clave, al buzón local
// de desarrollo (TRD D30 y D32). La elección se hace al arrancar el proceso, con su entorno.
import { Resend } from "resend";
import type { RenderedEmail } from "./render";

/** La API de Resend; el SDK leería `RESEND_BASE_URL` si no se le pasa. */
export const RESEND_API_URL = "https://api.resend.com";

export interface EmailTransport {
  readonly kind: "resend" | "mailbox";
  send(email: RenderedEmail): Promise<void>;
}

/** Donde el buzón de desarrollo guarda los emails (en `core`, una tabla de Postgres). */
export interface MailboxStore {
  save(email: RenderedEmail): Promise<void>;
}

/** Lo que el transporte usa del cliente de Resend (inyectable en los tests). */
export interface ResendClient {
  emails: {
    send(
      payload: { from: string; to: string[]; subject: string; html: string; text: string },
      options?: { idempotencyKey?: string },
    ): Promise<{
      data: unknown;
      error: { name: string; statusCode?: number | null } | null;
    }>;
  };
}

/** Fallo de envío sin el mensaje del proveedor, que puede llevar direcciones o claves. */
export class EmailSendError extends Error {
  override readonly name = "EmailSendError";
  constructor(
    readonly provider: string,
    readonly reason: string,
    readonly statusCode: number | null,
  ) {
    super(`Email not sent by ${provider}: ${reason}`);
  }
}

export function resendTransport(options: {
  apiKey: string;
  from: string;
  client?: ResendClient;
}): EmailTransport {
  // Con RESEND_DEBUG=true el SDK escribe en la consola el error crudo del proveedor (direcciones,
  // detalles de la petición), fuera de los logs sin datos: no se arranca así.
  if (process.env["RESEND_DEBUG"] === "true") {
    throw new Error(
      "RESEND_DEBUG=true no se admite: el SDK registraría errores con datos personales",
    );
  }
  // Siempre la API oficial: una RESEND_BASE_URL heredada no puede llevarse la clave y los enlaces.
  const client: ResendClient =
    options.client ?? new Resend(options.apiKey, { baseUrl: RESEND_API_URL });
  return {
    kind: "resend",
    async send(email) {
      let result: Awaited<ReturnType<ResendClient["emails"]["send"]>>;
      try {
        result = await client.emails.send({
          from: options.from,
          to: [email.to],
          subject: email.subject,
          html: email.html,
          text: email.text,
        });
      } catch {
        throw new EmailSendError("resend", "request_failed", null);
      }
      if (result.error !== null && result.error !== undefined) {
        throw new EmailSendError("resend", result.error.name, result.error.statusCode ?? null);
      }
      // Sin id no hay envío: el SDK devuelve `{ data: null, error: null }` ante un rechazo sin cuerpo.
      const data = result.data as { id?: unknown } | null;
      if (typeof data?.id !== "string" || data.id === "") {
        throw new EmailSendError("resend", "missing_id", null);
      }
    },
  };
}

export function mailboxTransport(store: MailboxStore): EmailTransport {
  return { kind: "mailbox", send: (email) => store.save(email) };
}

export type FocoEnv = "development" | "test" | "production";

/**
 * `test` siempre usa el buzón, aunque haya clave (los E2E montan el clon con su `.env` y leen el
 * buzón). Producción siempre envía por Resend y sin clave no arranca. En `development`, con clave se
 * envía de verdad y sin ella al buzón. `mailbox` solo se llama cuando se usa.
 */
export function chooseTransport(options: {
  focoEnv: FocoEnv;
  resendApiKey: string | undefined;
  from: string;
  mailbox: () => MailboxStore;
  resendClient?: ResendClient;
}): EmailTransport {
  if (options.focoEnv === "test") return mailboxTransport(options.mailbox());
  const apiKey = options.resendApiKey?.trim();
  if (apiKey !== undefined && apiKey !== "") {
    return resendTransport({
      apiKey,
      from: options.from,
      ...(options.resendClient === undefined ? {} : { client: options.resendClient }),
    });
  }
  if (options.focoEnv === "production") {
    throw new Error("RESEND_API_KEY es obligatoria con FOCO_ENV=production");
  }
  return mailboxTransport(options.mailbox());
}
