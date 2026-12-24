import { expect, test } from "bun:test";
import { RateLimited } from "../errors";
import { createAttemptLimiter, createSessionLimiter } from "./session";

test("cada sesión tiene su cupo; pasado, RateLimited con la espera", async () => {
  const limit = createSessionLimiter({ points: 3, durationSeconds: 60 });
  for (let i = 0; i < 3; i += 1) {
    await limit.ensureWithin("a");
    await limit.consume("a");
  }
  await expect(limit.ensureWithin("a")).rejects.toBeInstanceOf(RateLimited);
  const error = await limit.consume("a").catch((e: unknown) => e);
  expect(error).toBeInstanceOf(RateLimited);
  expect((error as RateLimited).retryAfterSeconds).toBeGreaterThan(0);
  expect((error as RateLimited).retryAfterSeconds).toBeLessThanOrEqual(60);
  await limit.ensureWithin("b");
  await limit.consume("b");
});

test("solo cuentan los intentos fallidos, y una ráfaga a la vez tampoco pasa del tope", async () => {
  const limit = createAttemptLimiter({ points: 3, durationSeconds: 60 });
  for (let i = 0; i < 10; i += 1) await (await limit.take("a"))!(false);
  const burst = await Promise.all(Array.from({ length: 6 }, () => limit.take("a")));
  const granted = burst.filter((settle) => settle !== null);
  expect(granted).toHaveLength(3);
  // Los rechazados no gastaron: en cuanto uno bueno termina, cabe otro.
  await granted[0]!(false);
  const again = await limit.take("a");
  expect(again).not.toBeNull();
  for (const settle of [granted[1]!, granted[2]!, again!]) await settle(true);
  expect(await limit.take("a")).toBeNull();
  expect(await limit.take("b")).not.toBeNull();
});

test("un intento que termina en la ventana siguiente no regala otro", async () => {
  const limit = createAttemptLimiter({ points: 2, durationSeconds: 1 });
  const slow = (await limit.take("a"))!;
  await (await limit.take("a"))!(true);
  await Bun.sleep(1_100);
  await slow(false);
  for (let i = 0; i < 2; i += 1) await (await limit.take("a"))!(true);
  expect(await limit.take("a")).toBeNull();
});
