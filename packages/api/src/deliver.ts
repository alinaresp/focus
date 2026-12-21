// Envío de un email de cuenta después de confirmar el caso de uso. Si falla, el cambio ya está
// hecho: se registra (sin el email ni el contenido) y se responde `emailSent: false` para que la
// interfaz ofrezca reenviar.
import { errorDiagnostics } from "@foco/core";
import type { Context } from "./trpc";

export async function deliver(
  ctx: Pick<Context, "log" | "requestId">,
  kind: string,
  send: () => Promise<void>,
): Promise<boolean> {
  try {
    await send();
    return true;
  } catch (error) {
    ctx.log.error(
      { requestId: ctx.requestId, kind, errors: errorDiagnostics(error, { messages: false }) },
      "no se pudo enviar el email",
    );
    return false;
  }
}
