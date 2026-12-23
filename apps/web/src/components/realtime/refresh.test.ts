// Relecturas en vivo: una por ráfaga, otra si algo cambia durante ella, y ninguna mientras viaja un
// cambio propio.
import { afterEach, beforeEach, expect, jest, test } from "bun:test";
import { createRefresher, GATHER_MS, holdRefresh, RETRY_MS } from "./refresh";

beforeEach(() => void jest.useFakeTimers());
afterEach(() => void jest.useRealTimers());

const micro = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

function setUp() {
  const reads: (() => void)[] = [];
  const ask = createRefresher(() => new Promise<void>((resolve) => reads.push(resolve)));
  return { reads, ask };
}

test("una ráfaga se lee una vez; lo que llega durante la lectura pide otra al terminar", async () => {
  const { reads, ask } = setUp();
  for (let i = 0; i < 5; i++) ask();
  jest.advanceTimersByTime(GATHER_MS);
  expect(reads).toHaveLength(1);
  ask();
  ask();
  jest.advanceTimersByTime(1_000);
  expect(reads).toHaveLength(1);
  reads[0]!();
  await micro();
  jest.advanceTimersByTime(GATHER_MS);
  expect(reads).toHaveLength(2);
  reads[1]!();
  await micro();
  jest.advanceTimersByTime(1_000);
  expect(reads).toHaveLength(2);
});

test("con un cambio propio en camino se espera al último, y después se lee una vez", () => {
  const { reads, ask } = setUp();
  const [first, second] = [holdRefresh(), holdRefresh()];
  ask();
  jest.advanceTimersByTime(1_000);
  ask();
  first();
  first();
  jest.advanceTimersByTime(1_000);
  expect(reads).toHaveLength(0);
  second();
  expect(reads).toHaveLength(1);
});

test("una lectura que falla se repite sola, sin esperar a otro aviso", async () => {
  let reads = 0;
  const ask = createRefresher(() => {
    reads += 1;
    return reads === 1 ? Promise.reject(new Error("sin red")) : Promise.resolve();
  });
  ask();
  jest.advanceTimersByTime(GATHER_MS);
  await micro();
  jest.advanceTimersByTime(RETRY_MS - 1);
  expect(reads).toBe(1);
  jest.advanceTimersByTime(1);
  await micro();
  expect(reads).toBe(2);
  jest.advanceTimersByTime(60_000);
  expect(reads).toBe(2);
});
