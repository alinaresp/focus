// Qué es irse de una página: de ello dependen «Cargando…» y que crear el primer proyecto lo abra.
import { expect, test } from "bun:test";
import { leavesPage } from "./navigation";

test("volver a la misma página o a un ancla suya no es irse; otra ruta u otro workspace, sí", () => {
  const from = "https://foco.test/me?w=casa";
  for (const same of ["/me?w=casa", "#contenido", "/me?w=casa#contenido", from]) {
    expect(leavesPage(same, from), same).toBe(false);
  }
  for (const other of ["/foco", "/me?w=taller", "/me", "https://otro.test/x"]) {
    expect(leavesPage(other, from), other).toBe(true);
  }
});
