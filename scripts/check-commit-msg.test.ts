// repo.commit-msg-rejects-invalid: tabla de mensajes válidos e inválidos (ESTANDARES §9).
import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkCommitMessage, commentPrefix } from "./check-commit-msg";

const body = "- Qué cambia y por qué.";
const footers =
  "Tests: repo.commit-msg-rejects-invalid\nRevisión: Codex (sin hallazgos)\nRefs: F0-T03";
const msg = (header: string, rest = `${body}\n\n${footers}`) => `${header}\n\n${rest}\n`;

const valid: [string, string][] = [
  ["mensaje completo", msg("chore(repo): 🔨 validar mensajes de commit")],
  ["gitmoji sin selector de variación", msg("perf(core): \u26A1 acelerar la consulta")],
  ["gitmoji con selector de variación", msg("perf(core): \u26A1\uFE0F acelerar la consulta")],
  ["gitmoji con ZWJ", msg("chore(repo): 🧑‍💻 mejorar el entorno")],
  [
    "cambio incompatible completo",
    msg(
      "feat(core)!: 💥 cursor de reconexión por seq",
      `${body}\n\nBREAKING CHANGE: el mensaje sub recibe since como seq;\nlos clientes viejos reciben resync.\n${footers}`,
    ),
  ],
  [
    "pies con continuación sangrada",
    msg(
      "fix(web): 🐛 corregir el contraste",
      `${body}\n\nTests: a.uno, b.dos,\n  c.tres\nRevisión: Codex (1 ronda)\nRefs: F1-T02`,
    ),
  ],
  [
    "tarea partida con letra en Refs",
    msg(
      "docs(docs): 📝 ordenar el plan",
      `${body}\n\nTests: a.uno\nRevisión: Codex (1 ronda)\nRefs: F0-T04b`,
    ),
  ],
  [
    "viñeta con continuación sangrada",
    msg(
      "fix(web): 🐛 corregir el contraste",
      `- Primera viñeta larga\n  que sigue aquí.\n- Otra.\n\n${footers}`,
    ),
  ],
  [
    "comentarios de git ignorados",
    `${msg("docs(docs): 📝 aclarar el flujo")}# Comentario de git\n`,
  ],
];

const invalid: [string, string, string][] = [
  ["sin gitmoji", msg("chore(repo): validar mensajes"), "gitmoji"],
  ["gitmoji de otro tipo", msg("feat(core): 🔧 algo nuevo"), "gitmoji"],
  ["tipo inventado", msg("feature(core): ✨ algo nuevo"), "tipo"],
  ["ámbito inventado", msg("feat(backend): ✨ algo nuevo"), "ámbito"],
  ["sin ámbito", msg("feat: ✨ algo nuevo"), "cabecera"],
  ["título con mayúscula", msg("feat(core): ✨ Algo nuevo"), "minúscula"],
  ["título con punto final", msg("feat(core): ✨ algo nuevo."), "punto"],
  ["cabecera de más de 72", msg(`feat(core): ✨ ${"a".repeat(70)}`), "72"],
  ["sin cuerpo", msg("feat(core): ✨ algo nuevo", footers), "cuerpo"],
  [
    "sin línea en blanco tras la cabecera",
    `feat(core): ✨ algo nuevo\n${body}\n\n${footers}\n`,
    "blanco",
  ],
  [
    "línea de cuerpo de más de 100",
    msg("feat(core): ✨ algo nuevo", `- ${"x".repeat(100)}\n\n${footers}`),
    "100",
  ],
  ["sin pies", msg("feat(core): ✨ algo nuevo", body), "Tests"],
  ["sin Revisión", msg("feat(core): ✨ algo", `${body}\n\nTests: a.b\nRefs: F0-T03`), "Revisión"],
  ["sin Refs", msg("feat(core): ✨ algo", `${body}\n\nTests: a.b\nRevisión: Codex (ok)`), "Refs"],
  [
    "Refs mal formado",
    msg("feat(core): ✨ algo", `${body}\n\nTests: a.b\nRevisión: Codex (ok)\nRefs: tarea 3`),
    "Refs",
  ],
  [
    "Refs con sufijo de más de una letra",
    msg("feat(core): ✨ algo", `${body}\n\nTests: a.b\nRevisión: Codex (ok)\nRefs: F0-T04ab`),
    "Refs",
  ],
  [
    "Revisión sin rellenar",
    msg("feat(core): ✨ algo", `${body}\n\nTests: a.b\nRevisión: Codex (…)\nRefs: F0-T03`),
    "Revisión",
  ],
  ["! sin 💥 ni BREAKING CHANGE", msg("feat(core)!: ✨ algo"), "💥"],
  ["! con 💥 sin BREAKING CHANGE", msg("feat(core)!: 💥 algo"), "BREAKING CHANGE"],
  [
    "BREAKING CHANGE sin !",
    msg("feat(core): ✨ algo", `${body}\n\nBREAKING CHANGE: rompe algo.\n${footers}`),
    "!",
  ],
  ["💥 sin !", msg("feat(core): 💥 algo"), "!"],
  ["mensaje vacío", "\n# solo comentarios\n", "vacío"],
  [
    "cuerpo en prosa",
    msg("feat(core): ✨ algo", `Cambia algo porque sí.\n\n${footers}`),
    "viñetas",
  ],
  [
    "Revisión sin Codex",
    msg("feat(core): ✨ algo", `${body}\n\nTests: a.b\nRevisión: pendiente\nRefs: F0-T03`),
    "Codex (",
  ],
];

describe("repo.commit-msg-rejects-invalid", () => {
  for (const [name, text] of valid) {
    test(`acepta: ${name}`, () => {
      expect(checkCommitMessage(text)).toEqual([]);
    });
  }
  for (const [name, text, hint] of invalid) {
    test(`rechaza: ${name}`, () => {
      const errors = checkCommitMessage(text);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.join("\n")).toContain(hint);
    });
  }
  // Con otro carácter configurado, las líneas de ayuda de git empiezan por él y no por «#».
  test.each([
    ["core.commentChar", ";", ";"],
    ["core.commentString", "//", "//"],
    // `auto`: git elige uno que el mensaje no use al principio de una línea; con «#» usado, «;».
    ["core.commentChar", "auto", ";"],
  ])("respeta %s = %s", async (key, value, mark) => {
    const repo = await mkdtemp(join(tmpdir(), "foco-commit-msg-"));
    try {
      const git = (...args: string[]) => Bun.spawnSync(["git", ...args], { cwd: repo });
      git("init", "-q");
      git("config", key, value);
      const file = join(repo, "MSG");
      const help = [
        `${mark} Please enter the commit message for your changes.`,
        `${mark}`,
        `${mark} On branch x`,
        `${mark} ------------------------ >8 ------------------------`,
        `${mark} Do not modify or remove the line above.`,
        "diff --git a/x b/x",
      ].join("\n");
      const check = async (text: string) => {
        await Bun.write(file, text);
        const child = Bun.spawnSync(["bun", join(import.meta.dir, "check-commit-msg.ts"), file], {
          cwd: repo,
        });
        return { code: child.exitCode, err: child.stderr.toString() };
      };
      const good = msg("docs(docs): 📝 aclarar el flujo");
      expect(await check(`${good}${help}\n`)).toEqual({ code: 0, err: "" });
      // Y «#» deja de ser un comentario: se queda en el commit.
      const hash = await check(`# no es un comentario\n${good}${help}\n`);
      expect(hash.code).toBe(1);
      expect(hash.err).toContain("cabecera");
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("con auto y sin la ayuda de git, la última línea es del mensaje", () => {
    const good = msg("docs(docs): 📝 aclarar el flujo");
    // `git commit -F`: git no añade nada, así que no quita nada y la línea llega al commit.
    const stray = `${good}\n; nota\n`;
    expect(checkCommitMessage(stray, commentPrefix(stray, "auto"))).not.toEqual([]);
    // Con su ayuda, sí es un comentario.
    const helped = `${good}\n; Please enter the commit message.\n;\n; On branch x\n`;
    expect(checkCommitMessage(helped, commentPrefix(helped, "auto"))).toEqual([]);
  });

  test("acepta los commits ya hechos en el repo", () => {
    // En un PR, GitHub prueba sobre una fusión que crea él. Las de la rama las rechaza scripts/ci.sh commits.
    const log = Bun.spawnSync(["git", "log", "--no-merges", "--format=%B%x00"], {
      cwd: import.meta.dir,
    });
    const messages = log.stdout
      .toString()
      .split("\0")
      .map((m) => m.trim())
      .filter(Boolean);
    expect(messages.length).toBeGreaterThan(0);
    for (const m of messages)
      expect({ m, errors: checkCommitMessage(`${m}\n`) }).toEqual({ m, errors: [] });
  });
});
