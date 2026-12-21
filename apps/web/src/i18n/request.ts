// Textos de la web (TRD D14): un solo idioma, `es`, con los mensajes de messages/es.json.
import { getRequestConfig } from "next-intl/server";
import messages from "../../messages/es.json";

export default getRequestConfig(async () => ({
  locale: "es",
  messages,
  // Hasta que una pantalla muestre fechas con la zona de la persona (su cuenta la guarda), UTC fijo:
  // servidor y navegador formatean igual.
  timeZone: "UTC",
}));
