import { afterAll, beforeAll, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { createPgTestDb } from "../../test/pg";
import { createDevMailbox, DEV_MAILBOX_LIMIT } from "./mailbox";

// Postgres real con REPEATABLE READ por defecto: dos envíos concurrentes desde dos conexiones no
// pueden dejar el buzón por encima del límite.
let db: Awaited<ReturnType<typeof createPgTestDb>>;
beforeAll(async () => {
  db = await createPgTestDb({
    sessionSql: "SET default_transaction_isolation = 'repeatable read'",
  });
});
afterAll(async () => {
  await db.close();
});

test("envíos concurrentes al buzón lleno no pasan del límite", async () => {
  const mailbox = createDevMailbox(db, "test");
  for (let round = 0; round < 5; round++) {
    await db.execute(sql`DELETE FROM dev_mail`);
    await db.execute(sql`INSERT INTO dev_mail (kind, recipient, subject, html, text)
      SELECT 'verify-email', 'lote@foco.test', 'n' || i, '<p>x</p>', 'x'
      FROM generate_series(1, ${DEV_MAILBOX_LIMIT - 1}) AS i`);
    await Promise.all(
      [1, 2, 3].map((n) =>
        mailbox.save({
          kind: "verify-email",
          to: "lote@foco.test",
          subject: `nuevo ${n}`,
          html: "<p>x</p>",
          text: "x",
        }),
      ),
    );
    const [row] = (await db.execute(sql`SELECT count(*)::int AS n FROM dev_mail`)).rows as [
      { n: number },
    ];
    expect(row.n).toBe(DEV_MAILBOX_LIMIT);
  }
});
