import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { palette } from "./palette";

// DESIGN-SYSTEM es la única fuente de colores: los emails copian el tema claro y esto lo vigila.
test("la paleta de los emails es la del tema claro de DESIGN-SYSTEM", () => {
  const doc = readFileSync(new URL("../../../docs/DESIGN-SYSTEM.md", import.meta.url), "utf8");
  const light = new Map(
    [...doc.matchAll(/^\| `(--color-[\w-]+)` \| [^|]+ \| `(#[0-9A-Fa-f]{6})` \|/gm)].map(
      (match) => [match[1]!, match[2]!.toUpperCase()],
    ),
  );
  for (const [token, value] of Object.entries(palette)) {
    expect({ token, value: light.get(token) }).toEqual({ token, value: value.toUpperCase() });
  }
});
