// Límites de frecuencia e inactividad con el reloj en la mano (TRD §8).
import { expect, test } from "bun:test";
import { createHub, type Socket } from "./hub";
import { isIdle, newLimits, takeMessage } from "./limits";
import { receive } from "./messages";

test("20 mensajes por segundo: ni más de golpe ni acumulando lo que no se usó", () => {
  const limits = newLimits(0);
  const burst = (at: number, count: number) =>
    Array.from({ length: count }, () => takeMessage(limits, at)).filter((r) => r === "ok").length;
  expect(burst(0, 30)).toBe(20);
  expect(burst(500, 30)).toBe(10);
  expect(burst(1_500, 30)).toBe(20);
  // Una hora callado no da para más de una ráfaga.
  expect(burst(3_600_000, 30)).toBe(20);
  // El reloj del sistema puede ir hacia atrás: ni regala mensajes ni deja el socket mudo.
  expect(burst(3_599_000, 1)).toBe(0);
  expect(burst(3_600_000, 30)).toBe(20);
});

test("quien insiste tras el límite se cierra; quien para, sigue", () => {
  const limits = newLimits(0);
  const results = Array.from({ length: 121 }, () => takeMessage(limits, 0));
  expect(results.slice(0, 20).every((r) => r === "ok")).toBe(true);
  expect(results.slice(20, 120).every((r) => r === "reject")).toBe(true);
  expect(results[120]).toBe("close");

  const patient = newLimits(0);
  for (let i = 0; i < 100; i++) takeMessage(patient, 0);
  expect(takeMessage(patient, 1_000)).toBe("ok");
  for (let i = 0; i < 19; i++) takeMessage(patient, 1_000);
  expect(takeMessage(patient, 1_000)).toBe("reject");
});

test("inactivo a los 60 s del último ping, no antes", () => {
  const limits = newLimits(1_000);
  expect(isIdle(limits, 60_999)).toBe(false);
  expect(isIdle(limits, 61_000)).toBe(true);
  limits.lastPingMs = 50_000;
  expect(isIdle(limits, 61_000)).toBe(false);
});

test("un ping que llega pasado el plazo cierra el socket en vez de revivirlo", () => {
  const open = () => {
    const closed: number[] = [];
    const ws = {
      data: {
        credentialId: "s",
        awaitingAuth: null,
        ip: "local",
        channels: new Set(),
        viewing: new Set(),
        expiry: null,
        limits: newLimits(0),
      },
      close: (code: number) => closed.push(code),
    } as unknown as Socket;
    hub.add(ws);
    return { ws, closed };
  };
  const hub = createHub(() => undefined);
  const late = open();
  expect(receive(hub, late.ws, '{"t":"ping"}', 60_000)).toBeNull();
  expect(late.closed).toEqual([4002]);
  expect(hub.has(late.ws)).toBe(false);
  const punctual = open();
  expect(receive(hub, punctual.ws, '{"t":"ping"}', 59_999)).toEqual({ t: "ping" });
  expect(receive(hub, punctual.ws, '{"t":"ping"}', 119_998)).toEqual({ t: "ping" });
  expect(punctual.closed).toEqual([]);
});

test("un `auth` que llega pasado el plazo no vale, aunque el temporizador se retrase", () => {
  const hub = createHub(() => undefined);
  const attempt = (nowMs: number) => {
    const closed: number[] = [];
    const ws = {
      data: {
        credentialId: null,
        awaitingAuth: { timer: setTimeout(() => undefined, 0), untilMs: 5_000 },
        ip: "local",
        channels: new Set(),
        viewing: new Set(),
        expiry: null,
        limits: newLimits(0),
      },
      close: (code: number) => closed.push(code),
    } as unknown as Socket;
    hub.add(ws);
    return { message: receive(hub, ws, '{"t":"auth","token":"x"}', nowMs), closed };
  };
  expect(attempt(4_999)).toEqual({ message: { t: "auth", token: "x" }, closed: [] });
  expect(attempt(5_000)).toEqual({ message: null, closed: [1008] });
});
