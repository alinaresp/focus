// Tipos de next-intl: las claves de `t()` se comprueban contra messages/es.json.
import type messages from "../../messages/es.json";

declare module "next-intl" {
  interface AppConfig {
    Locale: "es";
    Messages: typeof messages;
  }
}
