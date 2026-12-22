// Slug libre de un proyecto (en su workspace) o de un tablero (en su proyecto). Dos altas a la vez
// pueden elegir el mismo: el índice único lo dice y se vuelve a elegir con lo ya confirmado.
import type { Tx } from "../db/client";
import { uniqueViolation } from "../db/pg-errors";
import { Conflict } from "../errors";
import { freeSlug, slugOf, slugPrefix } from "../workspaces/naming";

const ATTEMPTS = 3;

export async function insertWithFreeSlug<T>(
  tx: Tx,
  input: {
    name: string;
    fallback: string;
    /** Slugs ya usados que empiezan por el prefijo. */
    taken: (prefix: string) => Promise<string[]>;
    insert: (tx: Tx, slug: string) => Promise<T>;
  },
): Promise<{ value: T; slug: string }> {
  const base = slugOf(input.name, input.fallback);
  for (let attempt = 1; ; attempt++) {
    const slug = freeSlug(base, new Set(await input.taken(slugPrefix(base))));
    try {
      // En un savepoint: el choque deshace solo el intento.
      const value = await tx.transaction((savepoint) => input.insert(savepoint, slug));
      return { value, slug };
    } catch (error) {
      const constraint = uniqueViolation(error);
      if (constraint === undefined || !constraint.endsWith("_slug_unique")) throw error;
      if (attempt === ATTEMPTS) throw new Conflict("slug_taken");
    }
  }
}
