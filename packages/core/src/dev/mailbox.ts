// Buzón local de desarrollo (TRD D32). Lo usan el transporte de `@foco/email` (para guardar) y la
// página /dev/buzon (para leer). Fuera de producción, y solo ahí: crearlo en producción falla.
import { desc, eq, lt, sql } from "drizzle-orm";
import { PgTransaction } from "drizzle-orm/pg-core";
import type { Db } from "../db/client";
import { devMail } from "../db/schema/dev-mailbox";
import type { FocoEnv } from "../env";

/** Cuántos emails guarda el buzón; al pasar de aquí se borran los más antiguos. */
export const DEV_MAILBOX_LIMIT = 500;

export interface DevMail {
  id: string;
  kind: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  createdAt: string;
}

export interface DevMailbox {
  save(email: {
    kind: string;
    to: string;
    subject: string;
    html: string;
    text: string;
  }): Promise<void>;
  /** Los más recientes primero; con `to`, solo los de esa dirección. */
  list(options?: { to?: string; limit?: number }): Promise<DevMail[]>;
}

export class DevMailboxInProduction extends Error {
  override readonly name = "DevMailboxInProduction";
  constructor() {
    super("El buzón de desarrollo no existe con FOCO_ENV=production");
  }
}

export function createDevMailbox(db: Db, focoEnv: FocoEnv): DevMailbox {
  if (focoEnv === "production") throw new DevMailboxInProduction();
  // Dentro de una transacción, `save` abriría un savepoint y Drizzle ignoraría el READ COMMITTED
  // que necesita el recorte: solo la conexión de nivel superior.
  if (db instanceof PgTransaction) {
    throw new TypeError("El buzón de desarrollo se crea con la conexión, no con una transacción");
  }
  const columns = {
    id: devMail.id,
    kind: devMail.kind,
    to: devMail.recipient,
    subject: devMail.subject,
    html: devMail.html,
    text: devMail.text,
    createdAt: devMail.createdAt,
  };
  return {
    async save(email) {
      // Insertar y recortar en una transacción, con un cerrojo para que dos envíos a la vez no
      // dejen el buzón por encima del límite. READ COMMITTED explícito: tras esperar el cerrojo,
      // cada sentencia ve lo que confirmó el envío anterior (con REPEATABLE READ no lo vería).
      await db.transaction(
        async (tx) => {
          await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('foco.dev_mail'))`);
          await tx.insert(devMail).values({
            kind: email.kind,
            recipient: email.to.trim().toLowerCase(),
            subject: email.subject,
            html: email.html,
            text: email.text,
          });
          // Se conservan los últimos por orden de llegada (`seq`) y se borra el resto.
          await tx
            .delete(devMail)
            .where(
              lt(
                devMail.seq,
                sql`(SELECT seq FROM ${devMail} ORDER BY seq DESC OFFSET ${DEV_MAILBOX_LIMIT - 1} LIMIT 1)`,
              ),
            );
        },
        { isolationLevel: "read committed" },
      );
    },
    async list(options = {}) {
      const limit = Math.min(Math.max(Math.trunc(options.limit ?? 50), 1), DEV_MAILBOX_LIMIT);
      const query = db.select(columns).from(devMail);
      const filtered =
        options.to === undefined
          ? query
          : query.where(eq(devMail.recipient, options.to.trim().toLowerCase()));
      return filtered.orderBy(desc(devMail.seq)).limit(limit);
    },
  };
}
