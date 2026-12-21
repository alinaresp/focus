// Buzón local de desarrollo (TRD D32): fuera de producción y sin RESEND_API_KEY, los emails se
// guardan aquí en vez de enviarse, y la web los muestra en /dev/buzon. En producción la tabla
// existe (las migraciones son las mismas) pero nadie escribe en ella: `createDevMailbox` se niega.
import { sql } from "drizzle-orm";
import { bigint, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const devMail = pgTable(
  "dev_mail",
  {
    id: uuid("id")
      .default(sql`uuidv7()`)
      .primaryKey(),
    // Orden de llegada asignado por la base: no depende de relojes ni de la conexión.
    seq: bigint("seq", { mode: "number" }).generatedAlwaysAsIdentity().notNull(),
    kind: text("kind").notNull(),
    recipient: text("recipient").notNull(),
    subject: text("subject").notNull(),
    html: text("html").notNull(),
    text: text("text").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .defaultNow()
      .notNull(),
  },
  (table) => [index("dev_mail_recipient_idx").on(table.recipient, table.seq)],
);
