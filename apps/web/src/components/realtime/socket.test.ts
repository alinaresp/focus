// La conexión de la pestaña con un socket de mentira: qué manda, cuándo se cierra y qué hace con lo
// que no entiende.
import { afterEach, beforeEach, expect, jest, test } from "bun:test";
import type { PresentPerson } from "@foco/core/realtime-protocol";
import { createRealtime, socketUrl } from "./socket";

const BOARD = "board:0190a000-0000-7000-8000-000000000001";
const TASK = "task:0190a000-0000-7000-8000-000000000002";
const person = (n: number): PresentPerson => ({
  userId: `0190a000-0000-7000-8000-00000000010${n}`,
  name: `Persona ${n}`,
  handle: `p${n}`,
  image: null,
});

beforeEach(() => void jest.useFakeTimers());
afterEach(() => void jest.useRealTimers());

function setUp() {
  const sockets: { target: EventTarget; sent: unknown[]; closed: boolean }[] = [];
  const page = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const realtime = createRealtime(
    () => {
      const socket = { target: new EventTarget(), sent: [] as unknown[], closed: false };
      sockets.push(socket);
      return Object.assign(socket.target, {
        send: (raw: string) => socket.sent.push(JSON.parse(raw)),
        close: () => (socket.closed = true),
      }) as unknown as WebSocket;
    },
    page as unknown as Document,
  );
  const say = (message: unknown, index = sockets.length - 1) =>
    sockets[index]!.target.dispatchEvent(
      new MessageEvent("message", {
        data: typeof message === "string" ? message : JSON.stringify(message),
      }),
    );
  const show = (state: "visible" | "hidden") => {
    page.visibilityState = state;
    page.dispatchEvent(new Event("visibilitychange"));
  };
  return { realtime, sockets, say, show };
}

test("espera a `ready`, se suscribe y dice que está; ocultar la pestaña lo cambia", () => {
  const { realtime, sockets, say, show } = setUp();
  realtime.watch(BOARD, () => undefined);
  const [socket] = sockets;
  expect(socket!.sent).toEqual([]);
  say({ t: "ready" });
  expect(socket!.sent).toEqual([{ t: "sub", channel: BOARD }]);
  say({ t: "subscribed", channel: BOARD });
  expect(socket!.sent.at(-1)).toEqual({ t: "presence", channel: BOARD, state: "here" });
  show("hidden");
  expect(socket!.sent.at(-1)).toEqual({ t: "presence", channel: BOARD, state: "away" });
  show("visible");
  expect(socket!.sent.at(-1)).toEqual({ t: "presence", channel: BOARD, state: "here" });
  jest.advanceTimersByTime(25_000);
  expect(socket!.sent.at(-1)).toEqual({ t: "ping" });
});

test("un socket para todas las pantallas; se cierra al irse la última, no al navegar", () => {
  const { realtime, sockets, say } = setUp();
  const first = realtime.watch(BOARD, () => undefined);
  const second = realtime.watch(BOARD, () => undefined);
  say({ t: "ready" });
  const task = realtime.watch(TASK, () => undefined);
  expect(sockets).toHaveLength(1);
  const { sent } = sockets[0]!;
  expect(sent).toEqual([
    { t: "sub", channel: BOARD },
    { t: "sub", channel: TASK },
  ]);
  first();
  first();
  expect(sent).toHaveLength(2);
  second();
  expect(sent.at(-1)).toEqual({ t: "unsub", channel: BOARD });
  task();
  // La pantalla siguiente llega enseguida: el mismo socket.
  jest.advanceTimersByTime(500);
  const next = realtime.watch(TASK, () => undefined);
  jest.advanceTimersByTime(5_000);
  expect([sockets.length, sockets[0]!.closed]).toEqual([1, false]);
  next();
  jest.advanceTimersByTime(1_000);
  expect(sockets[0]!.closed).toBe(true);
  realtime.watch(TASK, () => undefined);
  expect(sockets).toHaveLength(2);
});

test("la lista llega a cada pantalla; lo que no es del protocolo se ignora", () => {
  const { realtime, sockets, say } = setUp();
  const seen: (PresentPerson[] | null)[] = [];
  realtime.watch(BOARD, (users) => seen.push(users));
  say({ t: "ready" });
  for (const bad of [
    "no es json",
    { t: "presence", channel: BOARD },
    { t: "presence", channel: BOARD, users: [{ name: "Sin id" }] },
    { t: "presence", channel: TASK, users: [person(3)] },
  ]) {
    say(bad);
  }
  expect(seen).toEqual([]);
  // Los campos de más de una persona no llegan a la pantalla.
  say({ t: "presence", channel: BOARD, users: [{ ...person(1), email: "x@foco.test" }] });
  expect(seen).toEqual([[person(1)]]);
  // Quien se apunta después recibe la última.
  const late: (PresentPerson[] | null)[] = [];
  realtime.watch(BOARD, (users) => late.push(users));
  expect(late).toEqual([[person(1)]]);
  // Sin acceso, o sin conexión, no se sabe quién hay.
  say({ t: "unsubscribed", channel: BOARD, reason: "access_lost" });
  expect(seen.at(-1)).toBeNull();
  say({ t: "presence", channel: BOARD, users: [person(2)] });
  sockets[0]!.target.dispatchEvent(new Event("close"));
  expect(seen.at(-1)).toBeNull();
});

test("la URL: una ruta es del mismo origen, con el protocolo que toca", () => {
  expect(socketUrl("/ws", "https://foco.ejemplo.com")).toBe("wss://foco.ejemplo.com/ws");
  expect(socketUrl("/ws", "http://localhost:3000")).toBe("ws://localhost:3000/ws");
  expect(socketUrl("ws://localhost:3001/ws", "http://localhost:3000")).toBe(
    "ws://localhost:3001/ws",
  );
});
