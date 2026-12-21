// Opciones de Better Auth que fijan el esquema (TRD §5). F0-T09 las extiende con el adaptador,
// los emails y las rutas; `auth generate` las lee desde `auth.config.ts` para regenerar las tablas.
import type { BetterAuthOptions } from "better-auth";
import { organization } from "better-auth/plugins";

export const authSchemaOptions = {
  advanced: { database: { generateId: "uuid" } },
  user: {
    additionalFields: {
      handle: { type: "string", required: true, unique: true, input: true },
      timezone: { type: "string", required: true, defaultValue: "UTC", input: true },
    },
  },
  plugins: [
    organization({
      creatorRole: "owner",
      schema: {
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
      },
    }),
  ],
} satisfies BetterAuthOptions;
