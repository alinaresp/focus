// Solo para `bun run db:auth-schema` (README): la instancia real de Better Auth llega en F0-T09.
import { betterAuth } from "better-auth";
import { authSchemaOptions } from "./schema-options";

export const auth = betterAuth(authSchemaOptions);
