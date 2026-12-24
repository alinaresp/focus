import { expect, test } from "bun:test";
import type { RealtimeEvent } from "./protocol";
import { eventForScopes } from "./scopes";

const ID = "0190a000-0000-7000-8000-000000000001";
const USER = `user:${ID}`;
const base = {
  id: "e",
  seq: "1",
  createdAt: "2027-05-10T10:00:00Z",
  workspaceId: "w",
  projectId: "p",
  boardId: "b",
  taskId: "t",
};
const focus = {
  ...base,
  type: "pomodoro.started",
  payload: { sessionId: "s", task: { visible: true, title: "Secreta" } },
} as unknown as RealtimeEvent;
const other = { ...base, type: "workspace.deleted", payload: {} } as unknown as RealtimeEvent;

test("una sesión y un token con `read` lo reciben todo tal cual", () => {
  for (const scopes of [null, ["read"], ["read", "pomodoro"]] as const) {
    expect(eventForScopes(USER, focus, scopes)).toBe(focus);
    expect(eventForScopes(USER, other, scopes)).toBe(other);
  }
});

test("con `pomodoro` sin `read`, solo el temporizador; con `write` o nada, nada", () => {
  const seen = eventForScopes(USER, focus, ["pomodoro", "write"]);
  expect(seen).toMatchObject({
    type: "pomodoro.started",
    workspaceId: null,
    projectId: null,
    boardId: null,
    taskId: null,
    payload: { sessionId: "s", task: { visible: false } },
  });
  expect(JSON.stringify(seen)).not.toContain("Secreta");
  expect(eventForScopes(USER, other, ["pomodoro"])).toBeNull();
  // Por el canal de una tarea o un workspace, nada se lee sin `read`.
  expect(eventForScopes(`ws:${ID}`, focus, ["pomodoro"])).toBeNull();
  for (const scopes of [["write"], []] as const) {
    expect(eventForScopes(USER, focus, scopes)).toBeNull();
  }
});
