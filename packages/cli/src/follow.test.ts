import { expect, test } from "bun:test";
import type { FocusState } from "./clock";
import { follow } from "./follow";
import type { Io } from "./io";
import type { Session } from "./session";

// La hora del servidor trae microsegundos (PostgreSQL): dos estados del mismo milisegundo tienen orden.
test("una pausa contestada tarde no pisa una lectura posterior del mismo milisegundo", async () => {
  const at = (serverNow: string, status: "running" | "paused") =>
    ({
      serverNow,
      session: { id: "s1", status, plannedSeconds: 1500, elapsedSeconds: 0 },
    }) as unknown as FocusState;
  const pause = Promise.withResolvers<FocusState>();
  const read = Promise.withResolvers<FocusState>();
  const tick = Promise.withResolvers<void>();
  let calls = 0;
  let sleeps = 0;
  const io = {
    now: () => 0,
    sleep: (_: number, signal: AbortSignal) =>
      ++sleeps === 1
        ? tick.promise
        : new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve())),
  } as unknown as Io;
  // La primera llamada es la pausa; la segunda, la lectura.
  const session = {
    focus: () => (++calls === 1 ? pause.promise : read.promise),
  } as unknown as Session;

  const follower = follow(io, session, at("2026-12-24T10:00:00Z", "running"));
  const paused = follower.toggle();
  tick.resolve();
  read.resolve(at("2026-12-24T10:00:01.000900Z", "running"));
  await Bun.sleep(0);
  pause.resolve(at("2026-12-24T10:00:01.000100Z", "paused"));
  await paused;

  expect(follower.view().state.session?.status).toBe("running");
  follower.leave();
});
