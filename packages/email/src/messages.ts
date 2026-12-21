// Textos de los emails, en español y con los términos del glosario (CONTEXT). Las plantillas no
// llevan literales: todo lo que lee la persona sale de aquí.

export const PRODUCT_NAME = "Foco";

export const messages = {
  /** Cuando un dato de persona queda vacío tras limpiarlo (solo controles o espacios). */
  fallback: { greeting: "Hola:", someone: "Alguien", workspace: "un workspace" },
  layout: {
    footer:
      "Recibes este email porque alguien usó esta dirección en Foco. Si no fuiste tú, puedes ignorarlo.",
    linkFallback: "Si el botón no funciona, copia este enlace en tu navegador:",
  },
  verifyEmail: {
    subject: "Confirma tu email en Foco",
    preview: "Confirma tu email para empezar a usar Foco.",
    greeting: (name: string) => (name === "" ? "Hola:" : `Hola, ${name}:`),
    body: "Para terminar de crear tu cuenta, confirma que este email es tuyo. El enlace caduca en 24 horas.",
    action: "Confirmar mi email",
    otherBrowser:
      "Si lo abres en otro navegador, tendrás que elegir una contraseña nueva con «Recuperar contraseña».",
  },
  resetPassword: {
    subject: "Recupera tu contraseña de Foco",
    preview: "Elige una contraseña nueva para tu cuenta de Foco.",
    greeting: (name: string) => (name === "" ? "Hola:" : `Hola, ${name}:`),
    body: "Alguien pidió cambiar la contraseña de tu cuenta. El enlace sirve una sola vez y caduca en una hora; al usarlo se cierran tus otras sesiones.",
    action: "Elegir contraseña nueva",
    ignore: "Si no lo pediste tú, ignora este email: tu contraseña no cambia.",
  },
  invitation: {
    subject: (inviter: string, workspace: string) => `${inviter} te invitó a ${workspace}`,
    preview: (workspace: string) => `Únete a ${workspace} en Foco.`,
    body: (inviter: string, workspace: string) =>
      `${inviter} te invitó a unirte al workspace ${workspace} en Foco.`,
    asRole: {
      admin: "Entrarás con el rol Administrador.",
      member: "Entrarás con el rol Miembro.",
    },
    asGuest: "Entrarás con el rol Invitado: solo verás lo que te compartan.",
    action: "Ver la invitación",
    expires: (days: number) =>
      days === 1 ? "La invitación caduca en 1 día." : `La invitación caduca en ${days} días.`,
  },
  ownershipTransfer: {
    subject: (workspace: string) => `Ahora eres Propietario de ${workspace}`,
    preview: (workspace: string) => `La propiedad de ${workspace} es tuya.`,
    greeting: (name: string) => (name === "" ? "Hola:" : `Hola, ${name}:`),
    body: (previousOwner: string, workspace: string) =>
      `${previousOwner} te transfirió la propiedad del workspace ${workspace}. Ahora tienes el rol Propietario y ${previousOwner} pasa a Administrador.`,
    action: "Abrir el workspace",
  },
} as const;
