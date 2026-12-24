// Relecturas en vivo: una por ráfaga, otra si algo cambia durante ella, y ninguna mientras viaja un
// cambio propio.
import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import { TRPCClientError } from "@trpc/client";
import { createRefresher, GATHER_MS, holdRefresh, refreshIfChanged, RETRY_MS } from "./refresh";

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

describe("refreshIfChanged", () => {
  const live = new AbortController().signal;
  const serverError = (code: string) =>
    TRPCClientError.from({ error: { message: "", code: -32000, data: { code } } });

  test("pide la página si algo cambió o ya no hay acceso, y no si todo sigue igual", async () => {
    let asked = 0;
    const refresh = () => void asked++;
    await refreshIfChanged(async () => false, refresh, live);
    expect(asked).toBe(0);
    await refreshIfChanged(async () => true, refresh, live);
    expect(asked).toBe(1);
    for (const code of ["NOT_FOUND", "FORBIDDEN", "UNAUTHORIZED"]) {
      asked = 0;
      await refreshIfChanged(() => Promise.reject(serverError(code)), refresh, live);
      expect(asked).toBe(1);
    }
  });

  test("cortada al salir de la página o sin respuesta útil, no la pide: lo comprueba más tarde", async () => {
    const failures = [
      TRPCClientError.from(new TypeError("Load failed")),
      serverError("TOO_MANY_REQUESTS"),
      serverError("INTERNAL_SERVER_ERROR"),
    ];
    for (const failure of failures) {
      let [asked, checks] = [0, 0];
      const changed = async () => {
        checks += 1;
        if (checks === 1) throw failure;
        return true;
      };
      await refreshIfChanged(changed, () => void asked++, live);
      jest.advanceTimersByTime(RETRY_MS - 1);
      await micro();
      expect([checks, asked]).toEqual([1, 0]);
      jest.advanceTimersByTime(1);
      await micro();
      expect([checks, asked]).toEqual([2, 1]);
    }
  });

  test("si el marco cambia, ni repite la comprobación ni hace caso de la que estaba en camino", async () => {
    let [asked, checks] = [0, 0];
    const refresh = () => void asked++;
    const waiting = new AbortController();
    const failing = () => {
      checks += 1;
      return Promise.reject(new TypeError("Load failed"));
    };
    await refreshIfChanged(failing, refresh, waiting.signal);
    waiting.abort();
    jest.advanceTimersByTime(RETRY_MS * 3);
    await micro();
    expect([checks, asked]).toEqual([1, 0]);

    for (const settle of [async () => true, () => Promise.reject(serverError("NOT_FOUND"))]) {
      const flying = new AbortController();
      const check = refreshIfChanged(settle, refresh, flying.signal);
      flying.abort();
      await check;
      expect(asked).toBe(0);
    }
  });
});
