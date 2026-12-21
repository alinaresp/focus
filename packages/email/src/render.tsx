// De un mensaje de dominio (qué email, para quién, con qué datos) a asunto, HTML y texto plano.
import { render } from "@react-email/components";
import type { ReactElement } from "react";
import { messages } from "./messages";
import {
  type InvitationAccess,
  Invitation,
  OwnershipTransfer,
  ResetPassword,
  VerifyEmail,
} from "./templates";

export type EmailMessage =
  | { kind: "verify-email"; to: string; name: string; url: string }
  | { kind: "reset-password"; to: string; name: string; url: string }
  | {
      kind: "invitation";
      to: string;
      inviterName: string;
      workspaceName: string;
      access: InvitationAccess;
      expiresInDays: number;
      url: string;
    }
  | {
      kind: "ownership-transfer";
      to: string;
      name: string;
      previousOwnerName: string;
      workspaceName: string;
      url: string;
    };

export type EmailKind = EmailMessage["kind"];

export interface RenderedEmail {
  kind: EmailKind;
  to: string;
  subject: string;
  html: string;
  text: string;
}

export class InvalidEmailError extends Error {
  override readonly name = "InvalidEmailError";
  constructor(readonly field: string) {
    super(`Invalid email field: ${field}`);
  }
}

/** Largo máximo de un dato de persona dentro de un email (nombre, workspace). */
const MAX_FIELD = 200;
const MAX_URL = 2048;
/** Dos datos acotados más el texto fijo del asunto más largo. */
const MAX_SUBJECT = MAX_FIELD * 2 + 100;

/** ZWNJ y ZWJ: forman parte de nombres (persa, índicos) y de emojis compuestos. */
const JOINERS = "\u200C\u200D";

/**
 * Un dato de persona en una sola línea: sin controles, saltos ni marcas de formato como los
 * cambios de dirección (que en el asunto o en el texto plano partirían líneas o simularían otro
 * contenido), salvo los unificadores, y con largo acotado. Si no queda nada visible, vacío.
 */
export function oneLine(value: string, max: number = MAX_FIELD): string {
  const flat = value
    .replace(new RegExp(`(?:[\\p{Cc}\\u2028\\u2029]|(?![${JOINERS}])\\p{Cf})+`, "gu"), " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!new RegExp(`[^\\s${JOINERS}]`, "u").test(flat)) return "";
  const chars = [...flat];
  return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : flat;
}

/**
 * Un dato de persona limpio; si queda vacío (solo controles o espacios), el texto de respaldo:
 * un email de cuenta tiene que salir aunque el nombre no se pueda mostrar.
 */
const field = (value: string, fallback: string): string => oneLine(value) || fallback;

/** Solo enlaces http(s) absolutos, sin credenciales ni espacios: nunca `javascript:` ni `data:`. */
function safeUrl(value: string): string {
  if (value.length > MAX_URL || /[\s<>"']/.test(value) || !URL.canParse(value)) {
    throw new InvalidEmailError("url");
  }
  const url = new URL(value);
  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) {
    throw new InvalidEmailError("url");
  }
  return url.href;
}

function recipient(value: string): string {
  const to = value.trim().toLowerCase();
  if (to.length > 320 || !/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(to)) {
    throw new InvalidEmailError("to");
  }
  return to;
}

function build(message: EmailMessage): { subject: string; element: ReactElement } {
  const url = safeUrl(message.url);
  switch (message.kind) {
    case "verify-email":
      return {
        subject: messages.verifyEmail.subject,
        element: <VerifyEmail name={field(message.name, "")} url={url} />,
      };
    case "reset-password":
      return {
        subject: messages.resetPassword.subject,
        element: <ResetPassword name={field(message.name, "")} url={url} />,
      };
    case "invitation": {
      const inviter = field(message.inviterName, messages.fallback.someone);
      const workspace = field(message.workspaceName, messages.fallback.workspace);
      if (!Number.isInteger(message.expiresInDays) || message.expiresInDays < 1) {
        throw new InvalidEmailError("expiresInDays");
      }
      return {
        subject: messages.invitation.subject(inviter, workspace),
        element: (
          <Invitation
            inviterName={inviter}
            workspaceName={workspace}
            access={message.access}
            expiresInDays={message.expiresInDays}
            url={url}
          />
        ),
      };
    }
    case "ownership-transfer": {
      const workspace = field(message.workspaceName, messages.fallback.workspace);
      return {
        subject: messages.ownershipTransfer.subject(workspace),
        element: (
          <OwnershipTransfer
            name={field(message.name, "")}
            previousOwnerName={field(message.previousOwnerName, messages.fallback.someone)}
            workspaceName={workspace}
            url={url}
          />
        ),
      };
    }
  }
}

export async function renderEmail(message: EmailMessage): Promise<RenderedEmail> {
  const to = recipient(message.to);
  const { subject, element } = build(message);
  const [html, text] = await Promise.all([render(element), render(element, { plainText: true })]);
  // Los datos ya vienen acotados: el asunto no se vuelve a recortar, para que no pierda su forma.
  return { kind: message.kind, to, subject: oneLine(subject, MAX_SUBJECT), html, text };
}
