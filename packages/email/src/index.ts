// Punto de entrada del paquete de emails.
export { createMailer, type Mailer } from "./mailer";
export {
  type EmailKind,
  type EmailMessage,
  InvalidEmailError,
  type RenderedEmail,
  renderEmail,
} from "./render";
export type { InvitationAccess } from "./templates";
export {
  chooseTransport,
  EmailSendError,
  type EmailTransport,
  type MailboxStore,
  mailboxTransport,
  type ResendClient,
  resendTransport,
} from "./transport";
