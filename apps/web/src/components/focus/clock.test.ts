import type { FocusState } from "@foco/core";
import { describe, expect, test } from "bun:test";
import { arrived, clockText, hoursAndMinutes, newest, remainingMs } from "./clock";

const MIN = 60_000;

/** Un servidor simulado: su reloj es el único que decide; responde como `focus.status`. */
function simulation(plannedMinutes: number) {
  let now = 0;
  let elapsed = 0;
  let status: "running" | "paused" = "running";
  const answer = (): FocusState => ({
    serverNow: new Date(1_800_000_000_000 + now).toISOString(),
    session: {
      id: "s",
      kind: "focus",
      status,
      startedAt: new Date(1_800_000_000_000).toISOString(),
      plannedMinutes,
      elapsedMs: elapsed,
      cycleIndex: 1,
      task: null,
    },
    ended: null,
    next: { kind: "break", cycleIndex: 1, minutes: 5, longBreak: false },
    longBreakEvery: 4,
    focusMinutes: 25,
    sound: true,
  });
  return {
    answer,
    /** Pasa el tiempo de verdad. */
    wait(ms: number) {
      now += ms;
      if (status === "running") elapsed += ms;
    },
    set(next: "running" | "paused") {
      status = next;
    },
    get now() {
      return now;
    },
    get left() {
      return Math.max(0, plannedMinutes * MIN - elapsed);
    },
  };
}

describe("pomodoro.drift-under-1s", () => {
  test("25 minutos con pausas y la pestaña en segundo plano: menos de un segundo", () => {
    const server = simulation(25);
    // El reloj de la página empieza en otro punto: solo importa cuánto avanza.
    const page = () => 987_654.321 + server.now;
    const ask = (latency: number) => {
      const state = server.answer();
      server.wait(latency);
      arrived(state, page());
      return state;
    };
    let shown = ask(120);
    let worst = 0;
    const check = () => {
      worst = Math.max(worst, Math.abs(remainingMs(shown, page())! - server.left));
    };
    // En segundo plano la página se repinta una vez por minuto, o nada durante un rato.
    for (const [work, rest, step] of [
      [7 * MIN, 3 * MIN, 1_000],
      [9 * MIN, 45 * MIN, 60_000],
      [8.5 * MIN, 20_000, 8.5 * MIN],
    ] as const) {
      for (let spent = 0; spent < work; spent += step) {
        server.wait(step);
        check();
      }
      server.set("paused");
      shown = ask(200);
      server.wait(rest);
      check();
      server.set("running");
      shown = ask(80);
      check();
    }
    server.wait(server.left);
    check();
    expect(worst).toBeLessThan(1_000);
    expect(clockText(remainingMs(shown, page() + 1_000)!)).toBe("00:00");
  });
});

describe("adv.pomodoro.clock-skew-client", () => {
  test("la hora del equipo no cambia lo que se muestra", () => {
    const real = Date.now;
    const server = simulation(25);
    const state = server.answer();
    arrived(state, 0);
    try {
      for (const skew of [-3_600_000, 0, 3_600_000]) {
        Date.now = () => real() + skew;
        expect(clockText(remainingMs(state, 10 * MIN)!)).toBe("15:00");
        expect(Math.abs(arrived({}) - performance.now())).toBeLessThan(1_000);
      }
    } finally {
      Date.now = real;
    }
  });
});

test("en pausa no avanza, y nunca baja de cero", () => {
  const server = simulation(1);
  const running = server.answer();
  arrived(running, 0);
  expect(remainingMs(running, 5 * MIN)).toBe(0);
  server.wait(10_000);
  server.set("paused");
  const paused = server.answer();
  arrived(paused, 0);
  expect(clockText(remainingMs(paused, 5 * MIN)!)).toBe("00:50");
  expect(remainingMs({ session: null }, 0)).toBeNull();
});

test("los segundos se redondean hacia arriba y las horas aparecen solas", () => {
  expect([0, 1, 59_001, 60_000, 65 * MIN, 180 * MIN].map(clockText)).toEqual([
    "00:00",
    "00:01",
    "01:00",
    "01:00",
    "1:05:00",
    "3:00:00",
  ]);
  expect(hoursAndMinutes(75.9 * MIN)).toEqual({ hours: 1, minutes: 15 });
});

test("una respuesta vieja que llega tarde no pisa a la nueva", () => {
  const server = simulation(25);
  const old = server.answer();
  server.wait(1_000);
  const fresh = server.answer();
  expect(newest(fresh, old)).toBe(fresh);
  expect(newest(old, fresh)).toBe(fresh);
  expect(newest(undefined, old)).toBe(old);
});
