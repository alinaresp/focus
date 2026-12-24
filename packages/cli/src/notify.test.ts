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

  test("sin con qué avisar, nada", () => {
    for (const platform of ["linux", "darwin", "win32", "freebsd"]) {
      expect(noticeCommand(notice, { platform, env, which: () => null })).toBeNull();
    }
  });
});
