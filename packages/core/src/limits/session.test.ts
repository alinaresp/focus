import { expect, test } from "bun:test";
import { RateLimited } from "../errors";
import { createSessionLimiter } from "./session";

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
