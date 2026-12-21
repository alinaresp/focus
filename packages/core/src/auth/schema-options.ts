// Opciones de Better Auth que fijan el esquema (TRD §5). `better-auth.ts` las completa con el
// adaptador, los emails y las rutas; `auth generate` las lee desde `auth.config.ts` para regenerar
// las tablas.
import type { BetterAuthOptions } from "better-auth";
import { organization } from "better-auth/plugins";

export const userAdditionalFields = {
  handle: { type: "string", required: true, unique: true, input: true },
  timezone: { type: "string", required: true, defaultValue: "UTC", input: true },
} as const;

/** Hash de la prueba del alta (TRD D31): lo escribe y lo borra solo el servidor. */
export const accountAdditionalFields = {
  signupProofHash: { type: "string", required: false, input: false, returned: false },
  // Lo fija el trigger; `change-password` lo pasa con el valor que leyó para detectar otro cambio.
  passwordChangedAt: { type: "date", required: false, input: false, returned: false },
} as const;

/** Inicio de la autenticación que abrió la sesión (reloj de la base); ver el trigger de sesión. */
export const sessionAdditionalFields = {
  authenticatedAt: { type: "date", required: false, input: false, returned: false },
} as const;

/** Esquema del plugin `organization`: workspaces, miembros e invitaciones con grant. */
export const organizationSchema = {
  organization: {
    additionalFields: {
      key: { type: "string", required: true, unique: true, input: true },
      nextTaskNumber: { type: "number", required: true, defaultValue: 1, input: false },
      settings: { type: "json", required: false, input: false },
    },
  },
  invitation: {
    additionalFields: {
      grant: { type: "json", required: false, input: true },
    },
  },
} as const;

export const authSchemaOptions = {
  advanced: { database: { generateId: "uuid" } },
  user: { additionalFields: userAdditionalFields },
  account: { additionalFields: accountAdditionalFields },
  session: { additionalFields: sessionAdditionalFields },
  plugins: [organization({ creatorRole: "owner", schema: organizationSchema })],
} satisfies BetterAuthOptions;
