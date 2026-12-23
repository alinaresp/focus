// Los canales por los que se oye un workspace (TRD §8).
import type { WorkspaceStructure } from "@foco/core";
import { expect, test } from "bun:test";
import { workspaceChannels } from "./channels";

const structure = (role: WorkspaceStructure["role"]) =>
  ({
    workspaceId: "ws-1",
    role,
    projects: Array.from({ length: 30 }, (_, n) => ({ projectId: `p-${n}`, slug: `obra-${n}` })),
  }) as unknown as WorkspaceStructure;

test("el equipo oye el workspace entero", () => {
  expect(workspaceChannels(structure("member"), "obra-29")).toEqual(["ws:ws-1"]);
});

test("un guest oye sus proyectos hasta un tope, y siempre el que tiene abierto", () => {
  const channels = workspaceChannels(structure("guest"), "obra-29");
  expect(channels).toHaveLength(20);
  expect(channels.slice(0, 2)).toEqual(["project:p-29", "project:p-0"]);
  expect(workspaceChannels(structure("guest"))[0]).toBe("project:p-0");
});
