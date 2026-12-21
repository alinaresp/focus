// Solo para `bun run db:auth-schema` (README). La instancia que sirve peticiones es `createAuth`.
import { betterAuth } from "better-auth";
import { authSchemaOptions } from "./schema-options";

export const auth = betterAuth(authSchemaOptions);
