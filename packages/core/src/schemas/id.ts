// Ids que llegan del cliente. Un id mal formado se trata como uno que no existe (404): Postgres
// rechazaría el valor con un error interno.
import { z } from "zod";

const uuid = z.uuid();

export function uuidOrNull(value: unknown): string | null {
  const parsed = uuid.safeParse(value);
  return parsed.success ? parsed.data : null;
}
