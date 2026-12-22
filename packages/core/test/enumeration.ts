// escalation.key-enumeration-no-leak (TRD D49), compartido por PGlite y Postgres real: recorrer
// FOC-1…FOC-n sin acceso, más claves que no existen, da la misma respuesta y cuesta lo mismo. Las
// muestras de claves existentes e inexistentes se alternan, para que el calentamiento o una deriva
// del proceso no se confundan con una diferencia (ni la tapen), y se compara la mediana de cada grupo.
import { expect } from "bun:test";
import type { Db } from "../src/db/client";
import { NotFound } from "../src/errors";
import { updateTask } from "../src/usecases/tasks/update";
import type { createWorld } from "./fixtures/world";
import { session } from "./invitations";
import { addTask } from "./work";

type World = Awaited<ReturnType<typeof createWorld>>;

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
};

/** Margen de equivalencia: la mediana de un grupo, a menos de ×1,4 de la del otro. */
export const TIMING_MARGIN = 1.4;

export async function fillTasks(db: Db, world: World, count: number): Promise<number[]> {
  const tablero = world.work.boards.tablero;
  const numbers: number[] = [];
  for (let i = 0; i < count; i++) {
    const task = await addTask(db, {
      workspaceId: world.workspaces.foc,
      boardId: tablero.boardId,
      columnId: tablero.columns.not_started,
      title: `Relleno ${i}`,
    });
    numbers.push(task.number);
  }
  return numbers;
}

export async function checkKeyEnumeration(
  db: Db,
  world: World,
  who: "outsider" | "guestComment",
  existingNumbers: number[],
  rounds: number,
): Promise<void> {
  const actor = session(world.people[who]);
  const attempt = async (ref: string) => {
    const start = performance.now();
    const error = await updateTask(db, { actor, taskId: ref, changes: { priority: "low" } }).catch(
      (e: unknown) => e,
    );
    const elapsed = performance.now() - start;
    expect(error).toBeInstanceOf(NotFound);
    const shape = JSON.stringify({ ...(error as NotFound), message: (error as Error).message });
    return { elapsed, shape };
  };
  // Sin pertenecer a FOC, o como guest de FOC con grant solo sobre «Portada» (y su subtarea).
  const visible = new Set([world.work.tasks.portada.number, world.work.tasks.boceto.number]);
  const existing = existingNumbers.filter((n) => !visible.has(n));
  const top = Math.max(...existingNumbers);
  const shapes = new Set<string>();
  const found: number[] = [];
  const missing: number[] = [];
  // Calentamiento, fuera de la medida.
  for (let i = 0; i < 20; i++) {
    await attempt(`FOC-${existing[i % existing.length]}`);
    await attempt(`FOC-${top + 1000 + i}`);
  }
  for (let round = 0; round < rounds; round++) {
    for (const [i, n] of existing.entries()) {
      // Alternas, y en cada vuelta empieza un grupo distinto.
      const pair = [`FOC-${n}`, `FOC-${top + 100 + round * existing.length + i}`];
      if ((round + i) % 2 === 1) pair.reverse();
      for (const ref of pair) {
        const result = await attempt(ref);
        shapes.add(result.shape);
        (ref === `FOC-${n}` ? found : missing).push(result.elapsed);
      }
    }
    for (const ref of ["FOC-999999999", "ZZZ-1", crypto.randomUUID()]) {
      shapes.add((await attempt(ref)).shape);
    }
  }
  expect(shapes.size).toBe(1);
  const ratio = median(found) / median(missing);
  expect(ratio).toBeGreaterThan(1 / TIMING_MARGIN);
  expect(ratio).toBeLessThan(TIMING_MARGIN);
}
