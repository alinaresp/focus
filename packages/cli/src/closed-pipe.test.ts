// adv.cli.closed-pipe: quien lee la salida se va antes (`foco task list | head`).
import { describe, expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

const main = fileURLToPath(new URL("./main.ts", import.meta.url));

/** Ejecuta `foco` con una salida que ya nadie lee. Lo último que se oye es su código de salida. */
async function toNobody(argv: string, redirect: string) {
  const child = Bun.spawn(
    ["sh", "-c", `(sleep 0.3; bun "$0" ${argv} ${redirect}; echo "salió con $?" >&3) | true`, main],
    {
      env: { ...process.env, XDG_CONFIG_HOME: "/nonexistent", FOCO_TOKEN: "", FOCO_URL: "" },
      stdio: ["ignore", "ignore", "pipe", "pipe"],
    },
  );
  const [err, code] = await Promise.all([
    new Response(child.stderr).text(),
    new Response(Bun.file(child.stdio[3] as number)).text(),
    child.exited,
  ]);
  return { err, code: code.trim() };
}

describe.skipIf(process.platform === "win32")("adv.cli.closed-pipe", () => {
  test("no es un fallo: sale con 0 y sin decir nada", async () => {
    expect(await toNobody("--help", "")).toEqual({ err: "", code: "salió con 0" });
  }, 30_000);

  test("cerrada también la de errores, un error conserva su código", async () => {
    expect(await toNobody("no-existe", "2>&1")).toEqual({ err: "", code: "salió con 2" });
  }, 30_000);
});
