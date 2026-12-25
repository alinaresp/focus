// web.switch-workspace-order (filas 78 y 80): abrir B y enseguida C acaba siempre en C.
import { TRPCClientError } from "@trpc/client";
import { expect, test } from "bun:test";
import { enqueueActivation, needsActivation, waitForActivation } from "./activation-queue";

/** Lo que contesta la API cuando el activo ya no es el que se dijo. */
const refusal = TRPCClientError.from({
  error: { code: -32009, message: "", data: { code: "CONFLICT", reason: "active_changed" } },
});

/** Un servidor que guarda y contesta cuando se le dice; con `commit`, guarda antes de contestar. */
function server() {
  const sent: string[] = [];
  const answers = new Map<string, PromiseWithResolvers<void>>();
  const commits = new Map<string, () => void>();
  let active = "A";
  return {
    sent,
    active: () => active,
    /** Otra pestaña de la misma sesión. */
    choose: (workspaceId: string) => {
      active = workspaceId;
    },
    activate: (workspaceId: string, expected?: string) => ({
      workspaceId,
      expected,
      send: ({ expected }: { expected?: string | null }) => {
        sent.push(workspaceId);
        const answer = Promise.withResolvers<void>();
        answers.set(workspaceId, answer);
        let result: "saved" | "refused" | undefined;
        const commit = () => {
          if (result !== undefined) return;
          result = expected !== undefined && active !== expected ? "refused" : "saved";
          if (result === "saved") active = workspaceId;
        };
        commits.set(workspaceId, commit);
        return answer.promise.then(() => {
          commit();
          if (result === "refused") throw refusal;
        });
      },
    }),
    answer: (workspace: string) => answers.get(workspace)!.resolve(),
    /** La respuesta de la que está en curso, para darla más tarde. */
    answerOf: (workspace: string) => answers.get(workspace)!.resolve,
    commit: (workspace: string) => commits.get(workspace)!(),
    fail: (workspace: string) => answers.get(workspace)!.reject(new Error("sin red")),
  };
}
const settle = () => Bun.sleep(0);

test("web.switch-workspace-order: la segunda no sale hasta que contesta la primera, y gana", async () => {
  const api = server();
  void enqueueActivation(api.activate("B"));
  void enqueueActivation(api.activate("C"));
  let arrived = false;
  const leaving = waitForActivation().then(() => {
    arrived = true;
  });
  await settle();
  expect(api.sent).toEqual(["B"]);
  api.answer("B");
  await settle();
  expect(api.sent).toEqual(["B", "C"]);
  // Quien se va de la página espera a la última, no a la primera.
  expect(arrived).toBe(false);
  api.answer("C");
  await leaving;
  expect(api.active()).toBe("C");
});

test("web.switch-workspace-order: que falle una no impide la siguiente", async () => {
  const api = server();
  const first = enqueueActivation(api.activate("B"));
  const second = enqueueActivation(api.activate("C"));
  await settle();
  api.fail("B");
  await first;
  await settle();
  api.answer("C");
  await second;
  expect(api.active()).toBe("C");
  // Sin nada en curso no se espera a nadie.
  await waitForActivation();
});

test("una colgada no detiene a las siguientes", async () => {
  const api = server();
  const patience = 20;
  void enqueueActivation(api.activate("B"), patience);
  const second = enqueueActivation(api.activate("C"), patience);
  await Bun.sleep(patience * 3);
  expect(api.sent).toEqual(["B", "C"]);
  api.answer("C");
  await second;
  expect(api.active()).toBe("C");
  // La colgada se guarda al final y pisa a la última: se repite la última, y solo una vez.
  api.answer("B");
  await settle();
  expect(api.active()).toBe("B");
  expect(api.sent).toEqual(["B", "C", "C"]);
  api.answer("C");
  await waitForActivation();
  expect(api.active()).toBe("C");
  await settle();
  expect(api.sent).toHaveLength(3);
});

test("web.switch-workspace-order: repetir la última no pisa lo elegido después en otra pestaña", async () => {
  const api = server();
  const patience = 20;
  void enqueueActivation(api.activate("B"), patience);
  const second = enqueueActivation(api.activate("C"), patience);
  await Bun.sleep(patience * 3);
  api.answer("C");
  await second;
  // La colgada no llegó a guardarse; solo contesta tarde.
  api.choose("D");
  api.fail("B");
  await settle();
  expect(api.sent).toEqual(["B", "C", "C"]);
  api.answer("C");
  await waitForActivation();
  expect(api.active()).toBe("D");
});

test("web.switch-workspace-order: al repetirla, la que solo valía sobre otro activo lo sigue pidiendo", async () => {
  const api = server();
  const patience = 20;
  void enqueueActivation(api.activate("B"), patience);
  // El inicio tras entrar propone C si nadie ha elegido otro: la página vio A.
  const second = enqueueActivation(api.activate("C", "A"), patience);
  await Bun.sleep(patience * 3);
  // Otra pestaña elige B; la petición colgada de esta falla sin guardar nada.
  api.choose("B");
  api.answer("C");
  await second;
  api.fail("B");
  await settle();
  api.answer("C");
  await waitForActivation();
  expect(api.active()).toBe("B");
});

test("web.switch-workspace-order: la que ya cumplió su condición se repite sobre lo que la pisó", async () => {
  const api = server();
  const patience = 20;
  void enqueueActivation(api.activate("B"), patience);
  const second = enqueueActivation(api.activate("C", "A"), patience);
  await Bun.sleep(patience * 3);
  api.answer("C");
  await second;
  expect(api.active()).toBe("C");
  // La colgada se guarda ahora, sin que nadie más haya elegido nada.
  api.answer("B");
  await settle();
  expect(api.active()).toBe("B");
  api.answer("C");
  await waitForActivation();
  expect(api.active()).toBe("C");
});

test("web.switch-workspace-order: también si su respuesta llega después de repetirla", async () => {
  const api = server();
  const patience = 20;
  void enqueueActivation(api.activate("B"), patience);
  void enqueueActivation(api.activate("C", "A"), patience);
  await Bun.sleep(patience * 3);
  // C se guarda y su respuesta se retrasa; B se guarda después y contesta antes.
  api.commit("C");
  const late = api.answerOf("C");
  api.answer("B");
  await Bun.sleep(patience * 3);
  expect(api.active()).toBe("B");
  // La repetición aún no sabe que C se guardó: pide seguir en A, y se le niega.
  api.answer("C");
  await settle();
  expect(api.active()).toBe("B");
  late();
  await settle();
  api.answer("C");
  await waitForActivation();
  expect(api.active()).toBe("C");
  expect(api.sent).toEqual(["B", "C", "C", "C"]);
});

test("web.switch-workspace-order: la que se rechazó no pisó a nadie: no se repite sobre otra pestaña", async () => {
  const api = server();
  const patience = 20;
  void enqueueActivation(api.activate("B", "X"), patience);
  void enqueueActivation(api.activate("C", "A"), patience);
  await Bun.sleep(patience * 3);
  // C se guarda y su respuesta se retrasa; B, que pedía otra cosa, se rechaza.
  api.commit("C");
  const late = api.answerOf("C");
  api.answer("B");
  await Bun.sleep(patience * 3);
  api.answer("C");
  await settle();
  // Otra pestaña elige B antes de que llegue la primera respuesta de C.
  api.choose("B");
  late();
  await settle();
  api.answer("C");
  await waitForActivation();
  expect(api.active()).toBe("B");
  expect(api.sent).toEqual(["B", "C"]);
});

test("web.switch-workspace-order: si se perdió la respuesta de la que pudo pisarla, se repite sobre ella", async () => {
  const api = server();
  const patience = 20;
  void enqueueActivation(api.activate("B"), patience);
  void enqueueActivation(api.activate("C", "A"), patience);
  await Bun.sleep(patience * 3);
  // Las dos se guardan, B la última; la respuesta de B se pierde por el camino y la de C se retrasa.
  api.commit("C");
  const late = api.answerOf("C");
  api.commit("B");
  api.fail("B");
  await Bun.sleep(patience * 3);
  api.answer("C");
  await settle();
  expect(api.active()).toBe("B");
  late();
  await settle();
  api.answer("C");
  await waitForActivation();
  expect(api.active()).toBe("C");
});

test("web.switch-workspace-order: una que falla después no tapa a la que sí la pisó", async () => {
  const api = server();
  const patience = 20;
  void enqueueActivation(api.activate("D"), patience);
  void enqueueActivation(api.activate("B"), patience);
  void enqueueActivation(api.activate("C", "A"), patience);
  await Bun.sleep(patience * 5);
  // C se guarda y su respuesta se retrasa; B se guarda encima, y D falla sin guardar nada.
  api.commit("C");
  const late = api.answerOf("C");
  api.answer("B");
  await Bun.sleep(patience * 3);
  api.fail("D");
  await Bun.sleep(patience * 3);
  api.answer("C");
  await settle();
  expect(api.active()).toBe("B");
  late();
  await settle();
  api.answer("C");
  await waitForActivation();
  expect(api.active()).toBe("C");
});

test("web.switch-workspace-order: con dos dudosas, se repite sobre la que sí la pisó", async () => {
  const api = server();
  const patience = 20;
  void enqueueActivation(api.activate("D"), patience);
  void enqueueActivation(api.activate("B"), patience);
  void enqueueActivation(api.activate("C", "A"), patience);
  await Bun.sleep(patience * 5);
  // C se guarda y su respuesta se retrasa; D falla sin guardar nada, y la respuesta de B se pierde.
  api.commit("C");
  const late = api.answerOf("C");
  api.fail("D");
  await Bun.sleep(patience * 3);
  api.answer("C");
  await settle();
  api.commit("B");
  api.fail("B");
  await Bun.sleep(patience * 3);
  api.answer("C");
  await settle();
  expect(api.active()).toBe("B");
  late();
  for (let n = 0; n < 2; n++) {
    await settle();
    api.answer("C");
  }
  await waitForActivation();
  expect(api.active()).toBe("C");
});

test("web.switch-workspace-order: arreglado sobre una, no se repite sobre la otra", async () => {
  const api = server();
  const patience = 20;
  void enqueueActivation(api.activate("D"), patience);
  void enqueueActivation(api.activate("B"), patience);
  void enqueueActivation(api.activate("C", "A"), patience);
  await Bun.sleep(patience * 5);
  // Se guardan las tres, D la última; la respuesta de C se retrasa.
  for (const saved of ["C", "B", "D"]) api.commit(saved);
  const late = api.answerOf("C");
  for (const older of ["D", "B"]) {
    api.answer(older);
    await Bun.sleep(patience * 3);
    api.answer("C");
    await settle();
  }
  late();
  await settle();
  api.answer("C");
  await settle();
  expect(api.active()).toBe("C");
  // Otra pestaña elige B: ya no queda nada que arreglar aquí.
  api.choose("B");
  api.answer("C");
  await waitForActivation();
  expect(api.active()).toBe("B");
});

test("web.switch-workspace-order: volver a uno que ya era el activo cuenta si se pidió otro después", async () => {
  const api = server();
  const pending = enqueueActivation(api.activate("B"));
  await settle();
  // La página de A se cargó antes de que B se guardara: lo vio activo y dejará de serlo.
  expect(needsActivation("A", true)).toBe(true);
  expect(needsActivation("B", true)).toBe(false);
  expect(needsActivation("B", false)).toBe(true);
  api.answer("B");
  await pending;
  expect(needsActivation("A", true)).toBe(true);
});
