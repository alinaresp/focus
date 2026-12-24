// El título de una tarea puede llevar cualquier cosa: en ningún sistema entra en un programa.
import { describe, expect, test } from "bun:test";
import { noticeCommand } from "./notify";

const evil = `" & (do shell script "id") & "'; $(id) \`id\` <b>-- ]]>`;
const notice = { title: "Foco completado", body: evil };
const which = (name: string) => `/bin/${name}`;
const env = { FOCO_TOKEN: "secreto", HOME: "/home/x", VACIA: undefined };

describe("notificación del sistema", () => {
  test("Linux: argumentos tras `--`, sin etiquetas que se interpreten", () => {
    const { cmd, env: passed } = noticeCommand(notice, { platform: "linux", env, which })!;
    expect(cmd.slice(0, 4)).toEqual([
      "/bin/notify-send",
      "--app-name=Foco",
      "--",
      "Foco completado",
    ]);
    expect(cmd[4]).toContain("&lt;b&gt;");
    expect(passed).toEqual({ HOME: "/home/x" });
  });

  test("macOS: argumento del programa, no parte de él", () => {
    const { cmd } = noticeCommand(notice, { platform: "darwin", env, which })!;
    expect(cmd.at(-1)).toBe(evil);
    expect(cmd.slice(0, -1).join("\n")).not.toContain("do shell");
  });

  test("Windows y WSL: en variables, con el programa siempre igual", () => {
    const windows = noticeCommand(notice, { platform: "win32", env, which })!;
    const other = noticeCommand({ title: "x", body: "y" }, { platform: "win32", env, which })!;
    expect(windows.cmd).toEqual(other.cmd);
    expect(windows.env).toMatchObject({ FOCO_NOTICE_BODY: evil });
    expect(windows.env).not.toHaveProperty("FOCO_TOKEN");
    const wsl = { ...env, WSL_DISTRO_NAME: "Ubuntu", WSLENV: "A/p" };
    const linux = noticeCommand(notice, { platform: "linux", env: wsl, which })!;
    expect(linux.cmd).toEqual(windows.cmd);
    expect(linux.env["WSLENV"]).toBe("A/p:FOCO_NOTICE_TITLE:FOCO_NOTICE_BODY");
  });

  test("sin sonido, el aviso de Windows y de WSL se pide en silencio", () => {
    for (const [platform, from] of [
      ["win32", env],
      ["linux", { ...env, WSL_DISTRO_NAME: "Ubuntu" }],
    ] as const) {
      const system = { platform, env: from, which };
      const loud = noticeCommand(notice, system)!;
      const quiet = noticeCommand({ ...notice, silent: true }, system)!;
      // `<audio silent="true">` del toast: lo pone el programa o llega en una variable.
      expect(quiet.cmd.join("\n")).toMatch(/audio/);
      expect(quiet.cmd.join("\n")).toMatch(/silent/);
      expect([quiet.cmd, quiet.env]).not.toEqual([loud.cmd, loud.env]);
      expect(quiet.env).not.toHaveProperty("FOCO_TOKEN");
      if (platform === "linux") {
        // Desde WSL, una variable que no se nombra no llega a Windows.
        const crossing = quiet.env["WSLENV"]!.split(":");
        for (const name of Object.keys(quiet.env).filter((key) => key.startsWith("FOCO_"))) {
          expect(crossing).toContain(name);
        }
      }
    }
  });

  test("sin con qué avisar, nada", () => {
    for (const platform of ["linux", "darwin", "win32", "freebsd"]) {
      expect(noticeCommand(notice, { platform, env, which: () => null })).toBeNull();
    }
  });
});
