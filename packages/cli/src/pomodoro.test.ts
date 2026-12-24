import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
  completeFocus,
  discardFocus,
  pauseFocus,
  resumeFocus,
  startFocus,
  stopFocus,
} from "@foco/core";
import { addSession, clearFocus, passMinutes, sessionsOf } from "../../core/test/focus";
import { session } from "../../core/test/invitations";
import { createPgTestDb } from "../../core/test/pg";
import { fakeScreen } from "../test/screen";
import { setUp } from "../test/support";

let s: Awaited<ReturnType<typeof setUp>>;
let me: string;
beforeAll(async () => {
  s = await setUp();
  me = s.world.people.member;
});
afterAll(() => s.tearDown());
beforeEach(async () => {
  await clearFocus(s.db, me);
  await s.db.execute("DELETE FROM pomodoro_settings");
});

const web = () => ({ actor: session(me) });
const until = async (ready: () => boolean | Promise<boolean>) => {
  for (let i = 0; i < 400; i += 1) {
    if (await ready()) return;
    await Bun.sleep(5);
  }
  throw new Error("no ha llegado");
};
/** Como el worker: la sesión llega a cero y se cierra. */
async function runOut(minutes: number) {
  await passMinutes(s.db, me, minutes);
  const row = (await sessionsOf(s.db, me)).at(-1)!;
  await completeFocus(s.db, { sessionId: row.id, generation: row.timerGeneration });
}
const active = async () => (await sessionsOf(s.db, me)).some(({ status }) => status === "running");

describe("la sesión de foco", () => {
  test("iniciar con tarea, pausar, reanudar, ver y detener: es la misma que ve la web", async () => {
    const { foco } = await s.loggedIn("member");
    expect((await foco("pomodoro", "status")).out).toBe(
      "No hay ninguna sesión en marcha. Toca un foco de 25 min.\n",
    );
    const started = await foco("pomodoro", "start", "--task", "foc-1", "--minutes", "50");
    expect(started.out).toBe("● Foco · FOC-1 Portada\n  Quedan 50:00 de 50:00\n");
    const again = await foco("pomodoro", "start");
    expect([again.code, again.err]).toEqual([1, expect.stringContaining("Ya hay una sesión")]);
    await passMinutes(s.db, me, 20);
    expect((await foco("pomodoro", "pause")).out).toContain("Quedan 30:00 de 50:00 · en pausa");
    expect((await foco("pomodoro", "resume")).out).not.toContain("en pausa");
    expect((await foco("pomodoro", "stop")).out).toBe("✔ Foco terminado: 20 min.\n");
    const { code, err } = await foco("pomodoro", "stop");
    expect([code, err]).toEqual([5, "✘ No hay ninguna sesión en marcha.\n"]);
    expect(await sessionsOf(s.db, me)).toMatchObject([{ status: "completed", minutes: 20 }]);
  });

  test("al detenerla se cuenta lo que dice el servidor, sin una tarea que ya no se ve", async () => {
    const { io } = await s.loggedIn("member");
    const real = s.machine().io.fetch;
    const { foco } = s.machine({
      configDir: io.configDir,
      fetch: async (request) => {
        const stopping = request.url.includes("focus.stop");
        if (stopping) await s.db.execute("UPDATE tasks SET deleted_at = now() WHERE number = 1");
        return real(request);
      },
    });
    await foco("pomodoro", "start", "--task", "FOC-1");
    try {
      const { out } = await foco("pomodoro", "stop", "--json");
      expect(JSON.parse(out)).toMatchObject({ session: { task: { visible: false } } });
      expect(out).not.toContain("Portada");
    } finally {
      await s.db.execute("UPDATE tasks SET deleted_at = NULL WHERE number = 1");
    }
  });

  test("--discard la anula y --break inicia un descanso, que no lleva tarea", async () => {
    const { foco } = await s.loggedIn("member");
    await foco("pomodoro", "start");
    expect((await foco("pomodoro", "stop", "--discard")).out).toContain("no cuenta");
    expect((await foco("pomodoro", "start", "--break")).out).toStartWith("● Descanso\n");
    expect((await foco("pomodoro", "start", "--break", "--task", "FOC-1")).code).toBe(2);
    expect((await sessionsOf(s.db, me)).map(({ status }) => status)).toEqual([
      "abandoned",
      "running",
    ]);
  });

  test("minutos y ajustes fuera de lugar salen con 2; los demás se guardan", async () => {
    const { foco } = await s.loggedIn("member");
    for (const argv of [
      ["start", "--minutes", "0"],
      ["start", "--minutes", "181"],
      ["start", "--minutes", "1e2"],
      ["settings", "--every", "13"],
      ["settings", "--sound", "sí"],
      ["stats", "--day", "--week"],
      ["stats", "--from", "ayer"],
    ]) {
      expect([argv, (await foco("pomodoro", ...argv)).code]).toEqual([argv, 2]);
    }
    const { out } = await foco("pomodoro", "settings", "--focus", "50", "--auto-break", "on");
    expect(out).toContain("Foco                             50 min");
    expect((await foco("pomodoro", "settings")).out).toMatch(/El descanso empieza solo +sí/);
  });

  test("adv.token.pomodoro-start-with-task-needs-read: salida 4 y sin sesión, exista o no", async () => {
    const { foco } = await s.loggedIn("member", ["pomodoro"]);
    for (const ref of ["FOC-1", "FOC-9999"]) {
      const { code, err } = await foco("pomodoro", "start", "--task", ref);
      expect([code, err]).toEqual([4, "✘ Tu token no tiene el scope read.\n"]);
    }
    expect(await sessionsOf(s.db, me)).toEqual([]);
    expect((await foco("pomodoro", "start")).code).toBe(0);
    const reader = await s.loggedIn("member", ["read"]);
    const { code, err } = await reader.foco("pomodoro", "start", "--task", "FOC-1");
    expect([code, err]).toEqual([4, "✘ Tu token no tiene el scope pomodoro.\n"]);
  });

  test("la sesión es de la cuenta: se detiene aunque el workspace activo ya no valga", async () => {
    const { value } = await s.issue("member");
    const env = { FOCO_URL: "https://foco.test", FOCO_TOKEN: value, FOCO_WORKSPACE: "OTR" };
    const { foco } = s.machine({ env });
    expect((await foco("pomodoro", "start", "--task", "FOC-1")).code).toBe(0);
    expect((await foco("pomodoro", "stats")).code).toBe(0);
    expect((await foco("pomodoro", "stop")).code).toBe(0);
  });

  test("una tarea ajena no existe", async () => {
    const { foco } = await s.loggedIn("member");
    const { code, err } = await foco("pomodoro", "start", "--task", "OTR-1");
    expect([code, err]).toEqual([5, "✘ No existe la tarea OTR-1 o no tienes acceso.\n"]);
  });

  test("stats por tarea y workspace, y en CSV", async () => {
    const { foco } = await s.loggedIn("member");
    const taskId = s.world.work.tasks.portada.id;
    const day = Temporal.Now.zonedDateTimeISO("UTC").subtract({ days: 1 }).toPlainDate().toString();
    await addSession(s.db, me, { at: `${day}T10:00:00Z`, minutes: 75, taskId });
    await addSession(s.db, me, { at: `${day}T12:00:00Z`, minutes: 25 });
    const { out } = await foco("pomodoro", "stats");
    expect(out).toContain(": 1 h 40 min en 2 focos\n");
    expect(out).toMatch(/FOC-1 +Portada +1 h 15 min +1\n/);
    const only = await foco("pomodoro", "stats", "--task", "FOC-1", "--workspace", "foc", "--json");
    expect(JSON.parse(only.out)).toMatchObject({ ms: 75 * 60_000, sessions: 1 });
    expect((await foco("pomodoro", "stats", "--day")).out).toContain("0 min en 0 focos");
    const csv = (await foco("pomodoro", "stats", "--csv", "--from", day, "--to", day)).out;
    expect(csv.split("\n")[0]).toStartWith("fecha,inicio,minutos");
    expect(csv).toContain(`${day},10:00,75.00`);
    expect((await foco("pomodoro", "stats", "--workspace", "OTR")).code).toBe(5);
  });
});

describe("--wait", () => {
  test("al llegar a cero suena, avisa y ofrece el descanso, que también espera", async () => {
    const asked: string[] = [];
    const { screen, text } = fakeScreen();
    const { io } = await s.loggedIn("member");
    const there = s.machine({
      configDir: io.configDir,
      screen,
      interactive: true,
      confirm: async (message) => (asked.push(message), true),
    });
    const done = there.foco("pomodoro", "start", "--task", "FOC-1", "--wait");
    await until(() => text().includes("de 25:00"));
    expect(text()).toContain("● Foco · FOC-1 Portada");
    await runOut(25);
    await until(() => text().includes("de 05:00"));
    expect(asked).toEqual(["¿Descanso de 5 min?"]);
    expect(there.seen.notices).toEqual([{ title: "Foco completado", body: "FOC-1 Portada" }]);
    await runOut(5);
    const { code, out } = await done;
    expect([code, out]).toEqual([
      0,
      "✔ Foco completado (25 min).\n✔ Descanso completado (5 min).\n",
    ]);
    expect(there.seen.bells).toBe(2);
  });

  test("sin sonido no hay campana; con descanso automático sigue con él sin preguntar", async () => {
    const { foco, seen } = await s.loggedIn("member", undefined, {});
    await foco("pomodoro", "settings", "--sound", "off", "--auto-break", "on");
    const done = foco("pomodoro", "start", "--wait");
    await until(active);
    await runOut(25);
    await until(() => seen.notices.length === 1);
    await runOut(5);
    const { out } = await done;
    expect(out).toBe(
      "✔ Foco completado (25 min).\n● Ya ha empezado: Descanso\n✔ Descanso completado (5 min).\n",
    );
    expect(seen.bells).toBe(0);
    expect(seen.notices).toHaveLength(2);
  });

  test("en JSON también sigue con el descanso automático y lo cuenta todo al final", async () => {
    const { foco, seen } = await s.loggedIn("member");
    await foco("pomodoro", "settings", "--auto-break", "on");
    const done = foco("pomodoro", "start", "--wait", "--json");
    await until(active);
    await runOut(25);
    await until(() => seen.notices.length === 1);
    expect(seen.out).toBe("");
    await runOut(5);
    expect(JSON.parse((await done).out)).toMatchObject({
      sessions: [
        { kind: "focus", finished: true, elapsedMs: 25 * 60_000 },
        { kind: "break", finished: true, elapsedMs: 5 * 60_000 },
      ],
      now: { session: null },
    });
  });

  test("tras el descanso no se queda esperando el foco que empieza solo", async () => {
    const { foco } = await s.loggedIn("member");
    await foco("pomodoro", "settings", "--auto-focus", "on");
    const done = foco("pomodoro", "start", "--break", "--wait");
    await until(active);
    await runOut(5);
    expect((await done).out).toBe("✔ Descanso completado (5 min).\n● Ya ha empezado: Foco\n");
  });

  test("se pausa y se detiene con sus teclas; lo que se hace en la web también se ve", async () => {
    const { screen, text, press } = fakeScreen();
    const { foco } = await s.loggedIn("member", undefined, { screen });
    const done = foco("pomodoro", "start", "--wait");
    await until(() => text().includes("[p] pausar"));
    press("p");
    await until(() => text().includes("en pausa"));
    expect(await sessionsOf(s.db, me)).toMatchObject([{ status: "paused" }]);
    press("p");
    await until(() => text().lastIndexOf("[p] pausar") > text().lastIndexOf("[p] reanudar"));
    await pauseFocus(s.db, web());
    await until(() => text().split("en pausa").length > 2);
    press("s");
    const { code, out } = await done;
    expect([code, out]).toEqual([0, "✔ Foco terminado antes de tiempo (0 min).\n"]);
    expect(await sessionsOf(s.db, me)).toMatchObject([{ status: "completed" }]);
  });

  test("dejar de mirar no la detiene, y lo dice con una salida distinta de 0", async () => {
    for (const key of ["q", "\u0003"]) {
      await clearFocus(s.db, me);
      const { screen, text, press } = fakeScreen();
      const { foco } = await s.loggedIn("member", undefined, { screen });
      const done = foco("pomodoro", "start", "--wait");
      await until(() => text().includes("[p] pausar"));
      press(key);
      const { code, err } = await done;
      expect([code, err]).toEqual([1, expect.stringContaining("sigue en marcha")]);
      expect(await active()).toBe(true);
    }
  });

  test("en JSON no dibuja nada y dice si llegó a cero o la detuvieron en otro sitio", async () => {
    const { screen, raw } = fakeScreen();
    const { foco } = await s.loggedIn("member", undefined, { screen });
    const done = foco("pomodoro", "start", "--wait", "--json");
    await until(active);
    await passMinutes(s.db, me, 12);
    await stopFocus(s.db, web());
    const { code, out } = await done;
    expect(code).toBe(0);
    const { sessions } = JSON.parse(out) as {
      sessions: { finished: boolean; elapsedMs: number }[];
    };
    expect(sessions.map((one) => [one.finished, Math.floor(one.elapsedMs / 60_000)])).toEqual([
      [false, 12],
    ]);
    expect(raw()).toBe("");
  });

  test("si mientras no miraba terminó también la siguiente, no se inventa cómo acabó", async () => {
    let asleep = false;
    const { io } = await s.loggedIn("member");
    const { foco, seen } = s.machine({
      configDir: io.configDir,
      sleep: () => until(() => !asleep),
    });
    await foco("pomodoro", "start");
    asleep = true;
    const done = foco("pomodoro", "status", "--watch");
    await until(() => seen.requests.length === 2);
    await runOut(25);
    await startFocus(s.db, { ...web(), kind: "break" });
    await stopFocus(s.db, web());
    asleep = false;
    const { code, out } = await done;
    expect([code, out]).toEqual([0, "✔ Foco terminado.\n"]);
    expect(seen.notices).toEqual([]);
  });

  test("si se pierde el acceso a la tarea mientras cuenta, el final no dice cuál era", async () => {
    const { foco, seen } = await s.loggedIn("member");
    for (const json of [["--json"], []]) {
      await clearFocus(s.db, me);
      const done = foco("pomodoro", "start", "--task", "FOC-1", "--wait", ...json);
      await until(active);
      await s.db.execute("UPDATE tasks SET deleted_at = now() WHERE number = 1");
      try {
        await runOut(25);
        const { code, out } = await done;
        expect([code, out]).toEqual([0, expect.not.stringMatching(/Portada|FOC-1/)]);
      } finally {
        await s.db.execute("UPDATE tasks SET deleted_at = NULL WHERE number = 1");
      }
    }
    expect(seen.notices).toEqual(Array(2).fill({ title: "Foco completado", body: "25 min" }));
  });

  test("dejar de mirar corta también la pregunta que estaba en el aire", async () => {
    let interrupt = () => {};
    let hang = false;
    const cut: string[] = [];
    const { io } = await s.loggedIn("member");
    const real = s.machine().io.fetch;
    const { foco } = s.machine({
      configDir: io.configDir,
      onInterrupt: (listener) => ((interrupt = listener), () => {}),
      fetch: (request) => {
        if (!hang) return real(request);
        return new Promise((_, reject) => {
          request.signal.addEventListener("abort", () => {
            cut.push(new URL(request.url).pathname);
            reject(request.signal.reason as Error);
          });
          hang = false;
          interrupt();
        });
      },
    });
    const done = foco("pomodoro", "start", "--wait");
    await until(active);
    await Bun.sleep(20);
    hang = true;
    expect((await done).code).toBe(1);
    expect(cut).toEqual(["/api/trpc/focus.status"]);
  });

  test("Ctrl+C sin nada dibujado también la deja en marcha y lo dice", async () => {
    let interrupt = () => {};
    const { foco } = await s.loggedIn("member", undefined, {
      onInterrupt: (listener) => ((interrupt = listener), () => {}),
    });
    const done = foco("pomodoro", "start", "--wait", "--json");
    await until(active);
    await Bun.sleep(20);
    interrupt();
    const { code, err } = await done;
    expect([code, err]).toEqual([1, expect.stringContaining("sigue en marcha")]);
    expect(await active()).toBe(true);
  });

  test("un corte de red no la pierde; un token revocado, sí", async () => {
    const { screen, text } = fakeScreen();
    const { io } = await s.loggedIn("member");
    let down = false;
    const { foco } = s.machine({ configDir: io.configDir, screen });
    const real = s.machine().io.fetch;
    const flaky = s.machine({
      configDir: io.configDir,
      screen,
      fetch: async (request) => {
        if (down) throw new TypeError("sin red");
        return real(request);
      },
    });
    const done = flaky.foco("pomodoro", "start", "--wait");
    await until(() => text().includes("de 25:00"));
    down = true;
    await until(() => text().includes("Sin conexión"));
    await runOut(25);
    down = false;
    expect(await done).toMatchObject({ code: 0, out: "✔ Foco completado (25 min).\n" });

    const again = foco("pomodoro", "start", "--break", "--wait");
    await until(active);
    await s.db.execute("UPDATE api_tokens SET revoked_at = now() WHERE revoked_at IS NULL");
    expect((await again).code).toBe(3);
  });

  test("el título de la tarea no manda en la terminal mientras cuenta", async () => {
    await s.db.execute(
      `UPDATE tasks SET title = 'Hola\u001b[2J\u001b]0;roto\u0007\u202e\nadiós' WHERE number = 2`,
    );
    const { screen, raw, text, press } = fakeScreen();
    const { foco, seen } = await s.loggedIn("member", undefined, { screen });
    const done = foco("pomodoro", "start", "--task", "FOC-2", "--wait");
    await until(() => text().includes("de 25:00"));
    for (const bad of ["\u001b[2J", "\u001b]0", "\u0007", "\u202e"]) {
      expect(raw()).not.toContain(bad);
    }
    // En una línea: un salto descolocaría lo que se redibuja.
    expect(text()).toContain("FOC-2 Hola[2J]0;roto adiós\n");
    await runOut(25);
    await done;
    expect(JSON.stringify(seen.notices)).not.toMatch(/\\u/);
    press("q");
  });
});

test("adv.pomodoro.concurrent-start: la web y el CLI a la vez, una sola sesión", async () => {
  const db = await createPgTestDb({ max: 8 });
  const both = await setUp({ db: db as unknown as typeof s.db });
  try {
    const user = both.world.people.member;
    const { foco } = await both.loggedIn("member");
    for (let round = 0; round < 5; round += 1) {
      await clearFocus(both.db, user);
      const [fromWeb, fromCli] = await Promise.allSettled([
        startFocus(both.db, { actor: session(user), kind: "focus" }),
        foco("pomodoro", "start"),
      ]);
      const code = fromCli.status === "fulfilled" ? fromCli.value.code : null;
      expect([fromWeb.status, code]).toEqual(code === 0 ? ["rejected", 0] : ["fulfilled", 1]);
      expect(await sessionsOf(both.db, user)).toHaveLength(1);
    }
  } finally {
    await both.tearDown();
  }
});

describe("hallazgos de F2-T12", () => {
  test("sin sonido, el aviso se pide en silencio", async () => {
    const { foco, seen } = await s.loggedIn("member");
    await foco("pomodoro", "settings", "--sound", "off");
    const done = foco("pomodoro", "start", "--wait");
    await until(active);
    await runOut(25);
    expect((await done).code).toBe(0);
    expect(seen.notices).toEqual([
      { title: "Foco completado", body: "25 min", silent: true },
    ] as unknown as typeof seen.notices);
  });

  test("tras un corte solo sigue el descanso que continúa al foco mirado, no otro", async () => {
    let offline = false;
    let failed = 0;
    const { io } = await s.loggedIn("member");
    const { foco, seen } = s.machine({
      configDir: io.configDir,
      fetch: async (request) => {
        if (offline && request.url.includes("focus.status")) {
          failed += 1;
          throw new TypeError("sin red");
        }
        return io.fetch(request);
      },
    });
    await foco("pomodoro", "settings", "--auto-break", "on");
    const done = foco("pomodoro", "start", "--wait", "--json");
    await until(active);
    offline = true;
    await until(() => failed > 0);
    // Sin que se vea: el foco acaba, su descanso se anula y otro foco deja otro descanso.
    await runOut(25);
    await discardFocus(s.db, web());
    await startFocus(s.db, { ...web(), kind: "focus" });
    // Este foco ya no es la última por hora de inicio: se cierra el que está en marcha.
    const running = async () =>
      (await sessionsOf(s.db, me)).find(({ status }) => status === "running")!;
    await passMinutes(s.db, me, 25);
    const second = await running();
    await completeFocus(s.db, { sessionId: second.id, generation: second.timerGeneration });
    expect(await running()).toMatchObject({ kind: "break" });
    offline = false;
    const result = await Promise.race([done, Bun.sleep(2_000).then(() => null)]);
    if (result === null) {
      // Se cierra para no dejar el comando preguntando.
      await discardFocus(s.db, web());
      await done;
    }
    expect(result).not.toBeNull();
    expect(result!.code).toBe(0);
    expect((JSON.parse(result!.out) as { sessions: unknown[] }).sessions).toHaveLength(1);
    expect(seen.notices).toEqual([]);
  });

  test("una lectura que ya viajaba no deshace la pausa, aunque traiga una hora posterior", async () => {
    const { screen, text, press } = fakeScreen();
    const { io } = await s.loggedIn("member");
    const held = Promise.withResolvers<void>();
    let captured = false;
    let delivered = false;
    const { foco } = s.machine({
      configDir: io.configDir,
      screen,
      fetch: async (request) => {
        if (!request.url.includes("focus.status")) return io.fetch(request);
        if (captured) {
          // Ninguna lectura posterior corrige la pantalla.
          return new Promise<Response>((_, reject) => {
            const abort = () => reject(new DOMException("abortada", "AbortError"));
            if (request.signal.aborted) abort();
            else request.signal.addEventListener("abort", abort);
          });
        }
        captured = true;
        const response = await io.fetch(request);
        const body = await response.text();
        await held.promise;
        const later = new Date(Date.now() + 60_000).toISOString();
        delivered = true;
        return new Response(
          body.replace(/"serverNow":"[^"]+"/, `"serverNow":"${later}"`),
          response,
        );
      },
    });
    const done = foco("pomodoro", "start", "--wait");
    await until(() => captured && text().includes("[p] pausar"));
    press("p");
    await until(() => text().includes("[p] reanudar"));
    held.resolve();
    await until(() => delivered);
    await Bun.sleep(400);
    expect(text().lastIndexOf("[p] reanudar")).toBeGreaterThan(text().lastIndexOf("[p] pausar"));
    press("q");
    expect((await done).code).toBe(1);
    expect(await sessionsOf(s.db, me)).toMatchObject([{ status: "paused" }]);
  });

  test("la respuesta tardía de una pausa no pisa la reanudación que ya trajo una lectura", async () => {
    const { screen, text, press } = fakeScreen();
    const { io } = await s.loggedIn("member");
    const held = Promise.withResolvers<void>();
    let paused = false;
    let delivered = false;
    let frozen = false;
    const { foco } = s.machine({
      configDir: io.configDir,
      screen,
      fetch: async (request) => {
        if (request.url.includes("focus.pause")) {
          const response = await io.fetch(request);
          const body = await response.text();
          paused = true;
          await held.promise;
          delivered = true;
          return new Response(body, response);
        }
        if (frozen && request.url.includes("focus.status")) {
          // Ninguna lectura posterior corrige la pantalla.
          return new Promise<Response>((_, reject) => {
            const abort = () => reject(new DOMException("abortada", "AbortError"));
            if (request.signal.aborted) abort();
            else request.signal.addEventListener("abort", abort);
          });
        }
        return io.fetch(request);
      },
    });
    const drawnLast = (word: string, other: string) =>
      text().lastIndexOf(`[p] ${word}`) > text().lastIndexOf(`[p] ${other}`);
    const done = foco("pomodoro", "start", "--wait");
    await until(() => text().includes("[p] pausar"));
    press("p");
    // La pausa ya está hecha y se ve por las lecturas, con su respuesta sin llegar.
    await until(() => paused && drawnLast("reanudar", "pausar"));
    // Otro cliente reanuda, y una lectura lo trae.
    await resumeFocus(s.db, web());
    await until(() => drawnLast("pausar", "reanudar"));
    frozen = true;
    await Bun.sleep(50);
    held.resolve();
    await until(() => delivered);
    await Bun.sleep(400);
    expect(drawnLast("pausar", "reanudar")).toBe(true);
    press("q");
    expect((await done).code).toBe(1);
    expect(await sessionsOf(s.db, me)).toMatchObject([{ status: "running" }]);
  });

  test("stats --csv conserva los finales de línea de focus.export, sin dejar pasar controles", async () => {
    const { io } = await s.loggedIn("member");
    let exported = "";
    const { foco } = s.machine({
      configDir: io.configDir,
      fetch: async (request) => {
        const response = await io.fetch(request);
        if (request.url.includes("focus.export")) {
          const body = (await response.clone().json()) as { result: { data: { csv: string } } };
          exported = body.result.data.csv;
        }
        return response;
      },
    });
    const day = Temporal.Now.zonedDateTimeISO("UTC").subtract({ days: 1 }).toPlainDate().toString();
    const taskId = s.world.work.tasks.portada.id;
    await addSession(s.db, me, { at: `${day}T10:00:00Z`, minutes: 25, taskId });
    await s.db.execute(
      `UPDATE tasks SET title = E'\\x1b[2J\\rfalso\\x07' WHERE number = 1 AND id = '${taskId}'`,
    );
    try {
      const { code, out } = await foco("pomodoro", "stats", "--csv", "--from", day, "--to", day);
      expect(code).toBe(0);
      expect(exported).toContain("\r\n");
      expect(out.match(/\r?\n/g)).toEqual(exported.match(/\r\n/g));
      expect(out).not.toMatch(/\r(?!\n)|[^\P{Cc}\r\n]/u);
    } finally {
      await s.db.execute(`UPDATE tasks SET title = 'Portada' WHERE id = '${taskId}'`);
    }
  });
});
