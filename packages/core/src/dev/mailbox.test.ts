import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../test/db";
import { createDevMailbox, DEV_MAILBOX_LIMIT, DevMailboxInProduction } from "./mailbox";

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(async () => {
  await db.close();
});

const mail = (to: string, subject: string) => ({
  kind: "verify-email",
  to,
  subject,
  html: "<p>hola</p>",
  text: "hola",
});

describe("buzón de desarrollo", () => {
  test("con FOCO_ENV=production no se puede crear", () => {
    expect(() => createDevMailbox(db, "production")).toThrow(DevMailboxInProduction);
  });

  test("con una transacción no se puede crear: solo con la conexión de nivel superior", async () => {
    await db.transaction(async (tx) => {
      expect(() => createDevMailbox(tx, "development")).toThrow(TypeError);
    });
    expect(() => createDevMailbox(db, "development")).not.toThrow();
  });

  test("guarda y lista los más recientes primero, filtrando por destinatario", async () => {
    const mailbox = createDevMailbox(db, "test");
    await mailbox.save(mail("Ana@Foco.test", "uno"));
    await mailbox.save(mail("eva@foco.test", "dos"));
    await mailbox.save(mail("ana@foco.test", "tres"));
    const forAna = await mailbox.list({ to: "ANA@foco.test" });
    expect(forAna.map((m) => m.subject)).toEqual(["tres", "uno"]);
    expect(forAna.every((m) => m.to === "ana@foco.test")).toBe(true);
    expect((await mailbox.list({ limit: 1 })).map((m) => m.subject)).toEqual(["tres"]);
  });

  test(`no pasa de ${DEV_MAILBOX_LIMIT} emails: se borran los más antiguos`, async () => {
    const mailbox = createDevMailbox(db, "development");
    for (let i = 0; i < DEV_MAILBOX_LIMIT + 5; i++)
      await mailbox.save(mail("lote@foco.test", `n${i}`));
    const all = await mailbox.list({ limit: DEV_MAILBOX_LIMIT + 100 });
    expect(all).toHaveLength(DEV_MAILBOX_LIMIT);
    expect(all[0]?.subject).toBe(`n${DEV_MAILBOX_LIMIT + 4}`);
    expect(all.some((m) => m.subject === "n0")).toBe(false);
  });

  test("si el recorte falla, el email nuevo tampoco queda (insertar y recortar van juntos)", async () => {
    const mailbox = createDevMailbox(db, "development");
    const before = (await mailbox.list({ to: "atomico@foco.test" })).length;
    await db.execute(sql`CREATE FUNCTION foco_test_fail() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'recorte fallido'; END $$`);
    await db.execute(sql`CREATE TRIGGER foco_test_fail BEFORE DELETE ON dev_mail
      FOR EACH STATEMENT EXECUTE FUNCTION foco_test_fail()`);
    try {
      await expect(mailbox.save(mail("atomico@foco.test", "x"))).rejects.toThrow();
    } finally {
      await db.execute(sql`DROP TRIGGER foco_test_fail ON dev_mail`);
      await db.execute(sql`DROP FUNCTION foco_test_fail()`);
    }
    expect(await mailbox.list({ to: "atomico@foco.test" })).toHaveLength(before);
  });
});
