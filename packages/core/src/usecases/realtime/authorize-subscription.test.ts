// realtime.authorizeSubscription: quién puede suscribirse a cada canal (TRD §8).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTestDb, type TestDb } from "../../../test/db";
import { createWorld, type World, type WorldPerson } from "../../../test/fixtures/world";
import type { Actor } from "../../auth/can";
import { NotFound } from "../../errors";
import { authorizeSubscription } from "./authorize-subscription";

let db: TestDb;
let world: World;
beforeAll(async () => {
  db = await createTestDb();
  world = await createWorld(db);
});
afterAll(async () => {
  await db.close();
});

const as = (person: WorldPerson): Actor => ({
  via: "session",
  userId: world.people[person],
  activeWorkspaceId: null,
});
const sub = (actor: Actor, channel: string) => authorizeSubscription(db, { actor, channel });

describe("canal del workspace", () => {
  test("owner, admin y member se suscriben", async () => {
    for (const person of ["owner", "admin", "member"] as const) {
      await sub(as(person), `ws:${world.workspaces.foc}`);
    }
  });

  test("ws.guest-cannot-sub-workspace-channel: un guest con grant recibe NotFound", async () => {
    for (const person of ["guestView", "guestComment", "guestEdit"] as const) {
      await expect(sub(as(person), `ws:${world.workspaces.foc}`)).rejects.toBeInstanceOf(NotFound);
    }
  });

  test("ws.sub-unauthorized-channel-not-found: otro workspace, uno que no existe o mal formado", async () => {
    const channels = [
      `ws:${world.workspaces.otr}`,
      "ws:0190a000-0000-7000-8000-00000000dead",
      `ws:${world.workspaces.foc.toUpperCase()}`,
      `ws:${world.workspaces.foc} `,
      "ws:foco",
      `project:${world.spare.otrProject}`,
      `board:${world.work.boards.ajeno.boardId}`,
      `task:${world.work.tasks.factura.id}`,
      "project:0190a000-0000-7000-8000-00000000dead",
      "board:0190a000-0000-7000-8000-00000000dead",
      "task:0190a000-0000-7000-8000-00000000dead",
      // Un id de otro tipo, o una clave: el canal de una tarea va solo por su UUID.
      `project:${world.work.tasks.portada.id}`,
      `task:${world.resources.project}`,
      "task:FOC-1",
      "proyecto:x",
    ];
    for (const channel of channels) {
      await expect(sub(as("member"), channel)).rejects.toBeInstanceOf(NotFound);
    }
  });
});

describe("canales de proyecto, tablero y tarea", () => {
  test("ws.sub-unauthorized-channel-not-found: cada cual, solo lo que hoy puede leer", async () => {
    const { boards, tasks } = world.work;
    const producto = [
      `project:${world.resources.project}`,
      `board:${boards.tablero.boardId}`,
      `board:${boards.campana.boardId}`,
      `task:${tasks.texto.id}`,
      `task:${tasks.anuncio.id}`,
    ];
    const portada = [`task:${tasks.portada.id}`, `task:${tasks.boceto.id}`];
    const interno = [
      `project:${world.spare.focProject}`,
      `board:${boards.interno.boardId}`,
      `task:${tasks.nomina.id}`,
    ];
    const team = [...producto, ...portada, ...interno];
    const expected: Record<WorldPerson, string[]> = {
      owner: team,
      admin: team,
      member: team,
      guestView: [...producto, ...portada],
      guestEdit: [...producto, ...portada],
      // Con grant de tarea: ella y su subtarea, nunca su tablero ni su proyecto.
      guestComment: portada,
      outsider: [],
    };
    for (const [person, channels] of Object.entries(expected)) {
      const allowed: string[] = [];
      for (const channel of team) {
        try {
          await sub(as(person as WorldPerson), channel);
          allowed.push(channel);
        } catch (error) {
          expect(error).toBeInstanceOf(NotFound);
          expect((error as NotFound).message).not.toMatch(/project|board|task/);
        }
      }
      expect([person, allowed]).toEqual([person, team.filter((c) => channels.includes(c))]);
    }
  });
});

describe("canal de la cuenta", () => {
  test("cada cuenta se suscribe a su propio canal", async () => {
    await sub(as("guestView"), `user:${world.people.guestView}`);
  });

  test("ws.user-channel-not-spoofable: el de otra cuenta no existe", async () => {
    await expect(sub(as("member"), `user:${world.people.owner}`)).rejects.toBeInstanceOf(NotFound);
    await expect(sub({ via: "system" }, `user:${world.people.owner}`)).rejects.toBeInstanceOf(
      NotFound,
    );
  });

  test("con token: el suyo con `read` o `pomodoro`, y nunca el de otra", async () => {
    const token = (scopes: readonly ("read" | "write" | "pomodoro")[]) =>
      ({
        via: "token",
        userId: world.people.member,
        activeWorkspaceId: null,
        scopes,
        tokenId: crypto.randomUUID(),
        client: "cli",
      }) as const;
    const own = `user:${world.people.member}`;
    await sub(token(["read"]), own);
    await sub(token(["pomodoro"]), own);
    await expect(sub(token(["write"]), own)).rejects.toBeInstanceOf(NotFound);
    await expect(
      sub(token(["read", "write", "pomodoro"]), `user:${world.people.owner}`),
    ).rejects.toBeInstanceOf(NotFound);
  });
});
