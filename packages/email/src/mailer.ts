// El remitente de Foco: renderiza cada email y lo entrega al transporte elegido al arrancar.
import { type EmailMessage, renderEmail } from "./render";
import type { EmailTransport } from "./transport";

type Without<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;
type Params<K extends EmailMessage["kind"]> = Without<Extract<EmailMessage, { kind: K }>, "kind">;

export interface Mailer {
  readonly transport: EmailTransport["kind"];
  send(message: EmailMessage): Promise<void>;
  verifyEmail(params: Params<"verify-email">): Promise<void>;
  resetPassword(params: Params<"reset-password">): Promise<void>;
  invitation(params: Params<"invitation">): Promise<void>;
  ownershipTransfer(params: Params<"ownership-transfer">): Promise<void>;
}

export function createMailer(transport: EmailTransport): Mailer {
  const send = async (message: EmailMessage) => transport.send(await renderEmail(message));
  return {
    transport: transport.kind,
    send,
    verifyEmail: (params) => send({ kind: "verify-email", ...params }),
    resetPassword: (params) => send({ kind: "reset-password", ...params }),
    invitation: (params) => send({ kind: "invitation", ...params }),
    ownershipTransfer: (params) => send({ kind: "ownership-transfer", ...params }),
  };
}
