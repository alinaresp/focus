// Fila 31 del plan de F0, con conexiones de verdad y a través del manejador: dos altas del mismo
// email con handles distintos que pasan a la vez la búsqueda del email de Better Auth. La que pierde
// al insertar responde el mismo acuse neutro que la que gana: nadie sabe cuál creó la cuenta.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createTestAuth, STRONG_PASSWORD } from "../../test/auth";
import { createPgTestDb } from "../../test/pg";
import { user } from "../db/schema/auth";

let db: Awaited<ReturnType<typeof createPgTestDb>>;
beforeAll(async () => {
  db = await createPgTestDb();
});
afterAll(async () => {
  await db.close();
});

test("fila 31: dos altas simultáneas del mismo email responden igual y crean una cuenta", async () => {
  const email = "sara@foco.test";
  // Las dos esperan, ya comprobado que el email no existe, hasta que la otra llega al mismo punto.
  let arrived = 0;
  let release!: () => void;
  const together = new Promise<void>((resolve) => {
    release = resolve;
  });
  const t = createTestAuth(db, [email], {
    testHooks: {
      beforeUserCreate: async () => {
        arrived++;
        if (arrived === 2) release();
        await together;
      },
    },
  });
  const [first, second] = await Promise.all([
    t.signUp(email, { handle: "sara" }),
    t.signUp(email, { handle: "sara_bis" }),
  ]);
  expect(arrived).toBe(2);
  expect([first.status, second.status]).toEqual([200, 200]);
  expect(second.text).toBe(first.text);
  expect(first.body).toEqual({ status: true });
  const name = (cookies: string[]) => cookies.map((cookie) => cookie.split("=")[0]);
  expect(name(second.cookies)).toEqual(name(first.cookies));
  expect((await db.select({ id: user.id }).from(user).where(eq(user.email, email))).length).toBe(1);
  // La cuenta es de una de las dos; el enlace, abierto en su navegador, conserva su contraseña.
  const [created] = await db
    .select({ handle: user.handle })
    .from(user)
    .where(eq(user.email, email));
  const winner = created!.handle === "sara" ? first : second;
  await t.verify(email, winner.cookies);
  expect((await t.signIn(email, STRONG_PASSWORD)).status).toBe(200);
});
