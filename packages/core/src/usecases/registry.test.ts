// ESTANDARES §1.2: recorre todos los casos de uso (`src/usecases/<área>/<verbo>.ts`). Cada archivo
// exporta un único caso de uso definido con `writeUseCase` o `readUseCase`, y tiene su test al lado.
// Los de escritura deshacen su transacción si no emiten (events.no-notify-on-rollback) y, además,
// este test ejecuta su camino feliz (`<verbo>.example.ts`) sobre un mundo nuevo y exige sus eventos
// confirmados: no basta con que el test exista. Los de lectura corren en una transacción READ ONLY.
import { describe, expect, test } from "bun:test";
import { createTestDb } from "../../test/db";
import { expectEmits, type UseCaseExample } from "../../test/events";
import { createWorld } from "../../test/fixtures/world";
import { USE_CASE, type UseCase, type UseCaseInfo } from "./define";

const dir = new URL(".", import.meta.url).pathname;
const files = [...new Bun.Glob("*/*.ts").scanSync({ cwd: dir })].filter(
  (file) => !file.endsWith(".test.ts") && !file.endsWith(".example.ts"),
);

describe("casos de uso registrados", () => {
  for (const file of files) {
    test(`${file}: un solo caso de uso, con su test y, si escribe, con su evento`, async () => {
      const loaded: Record<string, unknown> = await import(`${dir}${file}`);
      const exported = Object.values(loaded);
      expect(exported).toHaveLength(1);
      const useCaseFn = exported[0] as UseCase<unknown, unknown>;
      const info: UseCaseInfo | undefined = useCaseFn[USE_CASE];
      expect(info?.kind === "write" || info?.kind === "read").toBe(true);
      expect(await Bun.file(`${dir}${file.replace(/\.ts$/, ".test.ts")}`).exists()).toBe(true);
      if (info?.kind !== "write") return;

      const examplePath = `${dir}${file.replace(/\.ts$/, ".example.ts")}`;
      expect(await Bun.file(examplePath).exists()).toBe(true);
      const { example } = (await import(examplePath)) as { example: UseCaseExample<unknown> };
      const db = await createTestDb();
      try {
        const world = await createWorld(db);
        await expectEmits(db, useCaseFn, await example.input(world, db), example.emits);
      } finally {
        await db.close();
      }
    });
  }
});
