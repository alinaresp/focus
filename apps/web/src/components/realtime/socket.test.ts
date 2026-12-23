// La conexión de la pestaña con un socket de mentira: qué manda, cuándo se cierra, cómo vuelve y qué
// hace con lo que no entiende.
import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import type { PresentPerson } from "@foco/core/realtime-protocol";
import { createRealtime, type Listener, socketUrl } from "./socket";

const BOARD = "board:0190a000-0000-7000-8000-000000000001";
const TASK = "task:0190a000-0000-7000-8000-000000000002";
const WS = "ws:0190a000-0000-7000-8000-000000000003";
const person = (n: number): PresentPerson => ({
  userId: `0190a000-0000-7000-8000-00000000010${n}`,
  name: `Persona ${n}`,
  handle: `p${n}`,
  image: null,
});
/** El evento `n`, del segundo `n` de las diez. */
const event = (n: number, extra: Record<string, unknown> = {}) => ({
  id: `0190a000-0000-7000-8000-0000000002${String(n).padStart(2, "0")}`,
  seq: n,
  createdAt: `2026-12-22T10:00:${String(n).padStart(2, "0")}.000000Z`,
  type: "task.moved",
  ...extra,
});
const onEvent = (n: number, extra?: Record<string, unknown>, channel = BOARD) => ({
  t: "event",
  channel,
  event: event(n, extra),
});

beforeEach(() => void jest.useFakeTimers());
afterEach(() => void jest.useRealTimers());

const micro = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

function setUp(options: { signedIn?: () => Promise<boolean> } = {}) {
  interface Fake {
    target: EventTarget;
    sent: Record<string, unknown>[];
    closed: boolean;
  }
  const sockets: Fake[] = [];
  const page = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const network = new EventTarget();
  const realtime = createRealtime({
    open: () => {
      const socket: Fake = { target: new EventTarget(), sent: [], closed: false };
      sockets.push(socket);
      return Object.assign(socket.target, {
        send: (raw: string) => socket.sent.push(JSON.parse(raw) as Record<string, unknown>),
        close: () => (socket.closed = true),
      }) as unknown as WebSocket;
    },
    page: page as unknown as Document,
    network,
    signedIn: options.signedIn ?? (() => Promise.resolve(true)),
    // Sin azar: la espera es la entera.
    random: () => 1,
  });
  const last = () => sockets.at(-1)!;
  const say = (...messages: unknown[]) => {
    for (const message of messages) {
      const data = typeof message === "string" ? message : JSON.stringify(message);
      last().target.dispatchEvent(new MessageEvent("message", { data }));
    }
  };
  const cut = (code = 1006) => last().target.dispatchEvent(new CloseEvent("close", { code }));
  const show = (state: "visible" | "hidden") => {
    page.visibilityState = state;
    page.dispatchEvent(new Event("visibilitychange"));
  };
  /** Lo que oye una pantalla, en orden. */
  const listen = (channel: string) => {
    const heard: string[] = [];
    const listener: Listener = {
      event: (e) => heard.push(`evento ${e.seq}`),
      resync: (first) => heard.push(first ? "recargar (primera)" : "recargar"),
      lost: () => heard.push("sin acceso"),
    };
    return { heard, stop: realtime.watch(channel, listener) };
  };
  return { realtime, sockets, last, say, cut, show, network, listen };
}
const subs = (sent: Record<string, unknown>[]) => sent.filter((message) => message["t"] === "sub");

test("espera a `ready`, se suscribe y dice que está; ocultar la pestaña lo cambia", () => {
  const { realtime, last, say, show } = setUp();
  realtime.watch(BOARD, { presence: () => undefined });
  expect(last().sent).toEqual([]);
  say({ t: "ready" });
  expect(last().sent).toEqual([{ t: "sub", channel: BOARD }]);
  say({ t: "subscribed", channel: BOARD });
  expect(last().sent.at(-1)).toEqual({ t: "presence", channel: BOARD, state: "here" });
  show("hidden");
  expect(last().sent.at(-1)).toEqual({ t: "presence", channel: BOARD, state: "away" });
  show("visible");
  expect(last().sent).toContainEqual({ t: "presence", channel: BOARD, state: "here" });
  // Al volver comprueba que la conexión sigue viva.
  expect(last().sent.at(-1)).toEqual({ t: "ping" });
});

test("solo dice que está viendo lo que tiene presencia y alguien la pinta", () => {
  const { realtime, last, say, listen } = setUp();
  listen(BOARD);
  realtime.watch(WS, { presence: () => undefined });
  say({ t: "ready" }, { t: "subscribed", channel: BOARD }, { t: "subscribed", channel: WS });
  expect(last().sent.filter((message) => message["t"] === "presence")).toEqual([]);
  realtime.watch(BOARD, { presence: () => undefined });
  expect(last().sent.at(-1)).toEqual({ t: "presence", channel: BOARD, state: "here" });
});

test("un socket para todas las pantallas; se cierra al irse la última, no al navegar", () => {
  const { realtime, sockets, say } = setUp();
  const first = realtime.watch(BOARD, {});
  const second = realtime.watch(BOARD, {});
  say({ t: "ready" });
  const task = realtime.watch(TASK, {});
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
  const next = realtime.watch(TASK, {});
  jest.advanceTimersByTime(5_000);
  expect([sockets.length, sockets[0]!.closed]).toEqual([1, false]);
  next();
  jest.advanceTimersByTime(1_000);
  expect(sockets[0]!.closed).toBe(true);
  realtime.watch(TASK, {});
  expect(sockets).toHaveLength(2);
});

test("la lista de presencia llega a cada pantalla; sin acceso o sin conexión, no se sabe", () => {
  const { realtime, say, cut } = setUp();
  const seen: (PresentPerson[] | null)[] = [];
  realtime.watch(BOARD, { presence: (users) => seen.push(users) });
  say({ t: "ready" });
  say({ t: "presence", channel: BOARD, users: [{ ...person(1), email: "x@foco.test" }] });
  // Los campos de más de una persona no llegan a la pantalla.
  expect(seen).toEqual([[person(1)]]);
  const late: (PresentPerson[] | null)[] = [];
  realtime.watch(BOARD, { presence: (users) => late.push(users) });
  expect(late).toEqual([[person(1)]]);
  say({ t: "unsubscribed", channel: BOARD, reason: "access_lost" });
  expect(seen.at(-1)).toBeNull();
  say({ t: "presence", channel: BOARD, users: [person(2)] });
  cut();
  expect(seen.at(-1)).toBeNull();
});

test("ws.event-payload-not-trusted-by-client: lo que no valida se ignora, y lo que sobra también", () => {
  const { listen, say } = setUp();
  const { heard } = listen(BOARD);
  say({ t: "ready" }, { t: "subscribed", channel: BOARD });
  const { id: _id, ...noId } = event(1);
  say(
    "no es json",
    "null",
    { t: "inventado", channel: BOARD },
    { t: "event", channel: BOARD },
    { t: "event", channel: BOARD, event: noId },
    onEvent(1, { id: "<img src=x>" }),
    onEvent(1, { createdAt: "ayer" }),
    onEvent(1, {}, TASK),
    onEvent(1, {}, "board:../../otro"),
  );
  expect(heard).toEqual([]);
  // Campos de más, en el evento o en el mensaje, no lo dejan fuera.
  say({ ...onEvent(2, { payload: { title: "<script>" }, isAdmin: true }), extra: 1 });
  expect(heard).toEqual(["evento 2"]);
});

describe("reconexión", () => {
  const joined = (channel = BOARD) => [{ t: "ready" }, { t: "subscribed", channel }];

  test("pide lo perdido desde el evento más reciente y aplica cada uno una sola vez", () => {
    const { listen, last, say, cut, sockets } = setUp();
    const { heard } = listen(BOARD);
    say(...joined(), { t: "resync", channel: BOARD });
    expect(heard.splice(0)).toEqual(["recargar (primera)"]);
    // El 5 se confirmó después del 9: el cursor se queda en el más reciente.
    say(onEvent(3), onEvent(9), onEvent(5), onEvent(5));
    expect(heard.splice(0)).toEqual(["evento 3", "evento 9", "evento 5"]);
    cut();
    jest.advanceTimersByTime(1_000);
    expect(sockets).toHaveLength(2);
    say({ t: "ready" });
    const { id, createdAt } = event(9);
    expect(last().sent).toEqual([{ t: "sub", channel: BOARD, since: id, sinceAt: createdAt }]);
    // La ventana trae también los ya vistos.
    say({ t: "subscribed", channel: BOARD }, onEvent(3), onEvent(5), onEvent(7), onEvent(12));
    say({ t: "resync", channel: BOARD });
    expect(heard).toEqual(["evento 7", "evento 12", "recargar"]);
  });

  test("si se corta a mitad de la puesta al día, se vuelve a pedir desde donde estaba", () => {
    const { listen, last, say, cut } = setUp();
    const { heard } = listen(BOARD);
    say(...joined(), onEvent(1));
    cut();
    jest.advanceTimersByTime(1_000);
    // Uno en vivo se adelanta a lo pendiente, y ahí se corta: aún no hay `subscribed`.
    say({ t: "ready" }, onEvent(50));
    cut();
    jest.advanceTimersByTime(2_000);
    say({ t: "ready" });
    expect(last().sent).toMatchObject([{ t: "sub", channel: BOARD, since: event(1).id }]);
    say(onEvent(3), onEvent(50), { t: "subscribed", channel: BOARD });
    expect(heard).toEqual(["evento 1", "evento 50", "evento 3"]);
    cut();
    jest.advanceTimersByTime(4_000);
    say({ t: "ready" });
    expect(last().sent).toMatchObject([{ since: event(50).id }]);
  });

  test("un evento antiguo que llega tarde y se reentrega no se repite", () => {
    const { listen, say } = setUp();
    const { heard } = listen(BOARD);
    const old = onEvent(1, { createdAt: "2026-12-22T09:00:00.000000Z" });
    say(...joined(), onEvent(50), old, old);
    expect(heard).toEqual(["evento 50", "evento 1"]);
  });

  test("sin eventos recibidos se suscribe sin `since`; quien deja un canal, lo olvida", () => {
    const { listen, last, say, cut } = setUp();
    const task = listen(TASK);
    listen(BOARD);
    say({ t: "ready" }, { t: "subscribed", channel: TASK }, onEvent(4, {}, TASK));
    task.stop();
    listen(TASK);
    cut();
    jest.advanceTimersByTime(1_000);
    say({ t: "ready" });
    expect(last().sent).toEqual([
      { t: "sub", channel: BOARD },
      { t: "sub", channel: TASK },
    ]);
  });

  test("espera 1, 2, 4… hasta 30 s; la red o la pestaña de vuelta la acortan", () => {
    const { realtime, listen, sockets, cut, network, show, say } = setUp();
    listen(BOARD);
    const states: string[] = [];
    realtime.onConnection(() => states.push(realtime.connection()));
    say(...joined());
    for (const seconds of [1, 2, 4, 8, 16, 30, 30]) {
      const before = sockets.length;
      cut();
      jest.advanceTimersByTime(seconds * 1_000 - 1);
      expect(sockets).toHaveLength(before);
      jest.advanceTimersByTime(1);
      expect(sockets).toHaveLength(before + 1);
    }
    expect(states).toEqual(["reconnecting"]);
    cut();
    network.dispatchEvent(new Event("online"));
    expect(sockets).toHaveLength(9);
    cut();
    show("hidden");
    show("visible");
    expect(sockets).toHaveLength(10);
    // Una conexión que aguanta empieza la cuenta de nuevo.
    say({ t: "ready" });
    expect(realtime.connection()).toBe("online");
    jest.advanceTimersByTime(10_000);
    cut();
    jest.advanceTimersByTime(1_000);
    expect(sockets).toHaveLength(11);
  });

  test("una conexión muerta sin aviso se detecta: sin red, sin `pong` o sin `ready`", () => {
    const { realtime, listen, sockets, network, say } = setUp();
    listen(BOARD);
    say(...joined());
    network.dispatchEvent(new Event("offline"));
    expect([realtime.connection(), sockets[0]!.closed]).toEqual(["reconnecting", true]);
    jest.advanceTimersByTime(1_000);
    // El segundo nunca contesta al abrirse.
    expect(sockets).toHaveLength(2);
    jest.advanceTimersByTime(10_000);
    expect(sockets[1]!.closed).toBe(true);
    jest.advanceTimersByTime(2_000);
    expect(sockets).toHaveLength(3);
    say(...joined());
    // Contesta al primer `ping`, y al segundo no.
    jest.advanceTimersByTime(25_000);
    expect(sockets[2]!.sent.at(-1)).toEqual({ t: "ping" });
    say({ t: "pong" });
    jest.advanceTimersByTime(24_000);
    expect(sockets[2]!.closed).toBe(false);
    jest.advanceTimersByTime(11_000);
    expect(sockets[2]!.closed).toBe(true);
  });

  test("con la sesión cerrada no insiste; si la sesión sigue viva, sí", async () => {
    let alive = false;
    const { realtime, listen, sockets, say, cut, show } = setUp({
      signedIn: () => Promise.resolve(alive),
    });
    listen(BOARD);
    say(...joined());
    cut(4001);
    await micro();
    expect(realtime.connection()).toBe("signedOut");
    jest.advanceTimersByTime(120_000);
    expect(sockets).toHaveLength(1);
    // Volver a la pestaña no insiste, salvo que se haya entrado de nuevo en otra.
    show("visible");
    await micro();
    expect([sockets.length, realtime.connection()]).toEqual([1, "signedOut"]);
    alive = true;
    show("visible");
    await micro();
    say(...joined());
    expect([sockets.length, realtime.connection()]).toEqual([2, "online"]);
    cut(4001);
    await micro();
    expect(realtime.connection()).toBe("reconnecting");
    jest.advanceTimersByTime(2_000);
    expect(sockets).toHaveLength(3);
  });

  test("sin nadie escuchando no reconecta", () => {
    const { listen, sockets, cut, say, network } = setUp();
    const { stop } = listen(BOARD);
    say(...joined());
    cut();
    stop();
    network.dispatchEvent(new Event("online"));
    jest.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
  });

  test("al volver con muchos canales no pasa del límite de mensajes del worker", () => {
    const { listen, last, say } = setUp();
    const names = Array.from(
      { length: 40 },
      (_, i) => `task:0190a000-0000-7000-8000-0000000003${String(i).padStart(2, "0")}`,
    );
    for (const name of names) listen(name);
    say({ t: "ready" });
    expect(subs(last().sent).length).toBeLessThan(20);
    jest.advanceTimersByTime(3_000);
    expect(subs(last().sent).map((message) => message["channel"])).toEqual(names);
  });

  test("un canal rechazado por el límite se vuelve a pedir; uno sin acceso, no", () => {
    const { listen, last, say } = setUp();
    const { heard } = listen(BOARD);
    const other = listen(TASK);
    say({ t: "ready" });
    say({ t: "error", code: "rate_limited", channel: BOARD });
    say({ t: "error", code: "not_found", channel: TASK });
    jest.advanceTimersByTime(1_000);
    expect(subs(last().sent).map((message) => message["channel"])).toEqual([BOARD, TASK, BOARD]);
    expect([heard, other.heard]).toEqual([[], ["sin acceso"]]);
  });
});

test("quien se apunta a un canal ya abierto recarga: sus datos pueden ser anteriores", () => {
  const { listen, say } = setUp();
  listen(BOARD);
  say({ t: "ready" }, { t: "subscribed", channel: BOARD }, onEvent(1));
  expect(listen(BOARD).heard).toEqual(["recargar (primera)"]);
});

test("la URL: una ruta es del mismo origen, con el protocolo que toca", () => {
  expect(socketUrl("/ws", "https://foco.ejemplo.com")).toBe("wss://foco.ejemplo.com/ws");
  expect(socketUrl("/ws", "http://localhost:3000")).toBe("ws://localhost:3000/ws");
  expect(socketUrl("ws://localhost:3001/ws", "http://localhost:3000")).toBe(
    "ws://localhost:3001/ws",
  );
});
