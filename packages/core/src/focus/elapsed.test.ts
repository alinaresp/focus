// Cálculo del tiempo de una sesión con marcas de tiempo (TRD §11, criterio C6).
import { describe, expect, test } from "bun:test";
import { deadline, elapsedMs, finishedAt, type TimedSession } from "./elapsed";

const at = (time: string) => `2027-01-04T${time}Z`;
const instant = (time: string) => Temporal.Instant.from(at(time));
const MINUTE = 60_000;

const session = (input: Partial<TimedSession> = {}): TimedSession => ({
  startedAt: at("09:00:00"),
  endedAt: null,
  plannedMinutes: 25,
  pauses: [],
  ...input,
});
const pause = (from: string, to: string | null) => ({
  pausedAt: at(from),
  resumedAt: to === null ? null : at(to),
});

describe("tiempo de una sesión", () => {
  test("en marcha suma desde el inicio, sin las pausas", () => {
    expect(elapsedMs(session(), instant("09:10:00"))).toBe(10 * MINUTE);
    const paused = session({
      pauses: [pause("09:05:00", "09:07:00"), pause("09:10:00", "09:20:00")],
    });
    expect(elapsedMs(paused, instant("09:25:00"))).toBe(13 * MINUTE);
  });

  test("en pausa no suma, tampoco si se detiene sin reanudar", () => {
    const paused = session({ pauses: [pause("09:05:00", null)] });
    expect(elapsedMs(paused, instant("09:05:00"))).toBe(5 * MINUTE);
    expect(elapsedMs(paused, instant("17:00:00"))).toBe(5 * MINUTE);
    const stopped = { ...paused, endedAt: at("09:25:00") };
    expect(elapsedMs(stopped, instant("17:00:00"))).toBe(5 * MINUTE);
  });

  test("nunca pasa de lo previsto ni baja de cero", () => {
    expect(elapsedMs(session(), instant("17:00:00"))).toBe(25 * MINUTE);
    expect(elapsedMs(session(), instant("08:00:00"))).toBe(0);
  });

  test("entiende las marcas como las escribe Postgres, con microsegundos y otra zona", () => {
    const pg = session({
      startedAt: "2027-01-04 05:00:00.000001-04",
      pauses: [{ pausedAt: "2027-01-04 09:05:00.5+00", resumedAt: "2027-01-04 14:36:00.5+05:30" }],
    });
    expect(elapsedMs(pg, instant("09:10:00.000001"))).toBe(9 * MINUTE);
  });

  test("llega a cero en lo previsto más las pausas; en pausa, nunca", () => {
    const paused = session({ pauses: [pause("09:05:00", "09:07:00")] });
    expect(deadline(paused)).toEqual(instant("09:27:00"));
    expect(finishedAt(paused, instant("09:26:59.999"))).toBeNull();
    expect(finishedAt(paused, instant("09:27:00"))).toEqual(instant("09:27:00"));
    expect(finishedAt(paused, instant("12:00:00"))).toEqual(instant("09:27:00"));
    const open = session({ pauses: [pause("09:05:00", null)] });
    expect(deadline(open)).toBeNull();
    expect(finishedAt(open, instant("17:00:00"))).toBeNull();
  });
});
