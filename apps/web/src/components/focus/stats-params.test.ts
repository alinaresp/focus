// La URL de las estadísticas es de cualquiera (adv.url-filters-tampering).
import { describe, expect, test } from "bun:test";
import { createLoader } from "nuqs/server";
import { statsInput, statsParams } from "./stats-params";

const load = createLoader(statsParams);
const read = (search: string) => statsInput(load(search));

describe("adv.url-filters-tampering en las estadísticas de foco", () => {
  test("una URL compartida se entiende entera", () => {
    expect(read("?desde=2027-01-01&hasta=2027-01-31&workspace=w1&tarea=FOC-42")).toEqual({
      from: "2027-01-01",
      to: "2027-01-31",
      workspaceId: "w1",
      taskId: "FOC-42",
    });
    expect(read("")).toEqual({});
  });

  test("lo que no tiene la forma se ignora, y nada más llega a la API", () => {
    const long = "x".repeat(65);
    expect(read(`?desde=ayer&hasta=2027-1-1&workspace=${long}&tarea=%20&userId=otra`)).toEqual({});
    expect(read("?tarea=%20FOC-1%20")).toEqual({ taskId: "FOC-1" });
  });
});
