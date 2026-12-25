// Valida un mensaje de commit contra ESTANDARES §9. Uso (hook commit-msg): bun scripts/check-commit-msg.ts <archivo>
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const TYPES = [
  "feat",
  "fix",
  "refactor",
  "perf",
  "test",
  "docs",
  "style",
  "build",
  "ci",
  "chore",
  "revert",
] as const;
type CommitType = (typeof TYPES)[number];

const SCOPES = [
  "core",
  "api",
  "web",
  "worker",
  "cli",
  "mcp",
  "email",
  "db",
  "infra",
  "ci",
  "deps",
  "docs",
  "repo",
] as const;

// Gitmoji permitidos por tipo, sin el selector de variación U+FE0F (se compara sin él).
const GITMOJI: Record<CommitType, readonly string[]> = {
  feat: [
    "✨",
    "👔",
    "🛂",
    "🥅",
    "🗃",
    "💄",
    "♿",
    "📱",
    "🚸",
    "💫",
    "🌐",
    "💬",
    "🦺",
    "🧵",
    "🩺",
    "🔊",
    "🧱",
    "🏷",
    "🚩",
  ],
  fix: ["🐛", "🩹", "🔒", "🚑", "🥅", "✏", "♿"],
  refactor: ["♻", "🎨", "🏗", "🚚", "⚰", "🔥", "🗑"],
  perf: ["⚡"],
  test: ["✅", "📸", "🤡"],
  docs: ["📝", "💡", "📄"],
  style: ["🎨", "🚨"],
  build: ["📦", "➕", "➖", "⬆", "⬇", "📌"],
  ci: ["👷", "💚", "🚀"],
  chore: ["🔧", "🔨", "🧑‍💻", "🙈", "🌱", "🔐", "🔖", "🎉"],
  revert: ["⏪"],
};
const BREAKING_GITMOJI = "💥";

const HEADER_MAX = 72;
const BODY_LINE_MAX = 100;
const FOOTER = /^(BREAKING CHANGE|Tests|Revisión|Refs): (.*)$/;
const HEADER = /^([a-z]+)\(([a-z]+)\)(!?): (\S+) (.+)$/;

const graphemes = new Intl.Segmenter("es", { granularity: "grapheme" });
const length = (text: string): number => [...graphemes.segment(text)].length;
const stripVariation = (text: string): string => text.replaceAll("\uFE0F", "");

/** Los que prueba git, en este orden, con `core.commentChar = auto`. */
const COMMENT_CHARS = "#;@!$%^&|:";

/** Con qué empiezan los comentarios de git en este mensaje, según `core.commentChar`. */
export function commentPrefix(raw: string, configured: string): string {
  if (configured !== "auto") return configured === "" ? "#" : configured;
  // git elige uno que el mensaje no use y escribe con él su ayuda, que va al final: un bloque seguido
  // con el carácter solo en alguna línea. Sin ella (`commit -F`) no quita nada, y aquí tampoco.
  const lines = raw.replaceAll("\r\n", "\n").split("\n");
  const scissors = lines.findIndex((line) => line.includes(" >8 ---"));
  const help = scissors === -1 ? lines : lines.slice(0, scissors + 1);
  while (help.at(-1) === "") help.pop();
  const mark = help.at(-1)?.charAt(0) ?? "";
  if (mark === "" || !COMMENT_CHARS.includes(mark)) return "#";
  if (scissors !== -1) return mark;
  const start = help.findLastIndex((line) => !line.startsWith(mark)) + 1;
  return help.slice(start).includes(mark) ? mark : "\0";
}

// Quita los comentarios de git y todo lo que hay tras la línea de tijeras de `commit -v`.
function cleanup(raw: string, comment: string): string[] {
  const lines: string[] = [];
  for (const line of raw.replaceAll("\r\n", "\n").split("\n")) {
    if (line.startsWith(`${comment} `) && line.includes(">8")) break;
    if (line.startsWith(comment)) continue;
    lines.push(line.trimEnd());
  }
  while (lines.length > 0 && lines.at(-1) === "") lines.pop();
  while (lines.length > 0 && lines[0] === "") lines.shift();
  return lines;
}

function checkHeader(header: string, errors: string[]): { breaking: boolean } {
  if (length(header) > HEADER_MAX) {
    errors.push(`La cabecera tiene ${length(header)} caracteres; el máximo es ${HEADER_MAX}.`);
  }
  const match = HEADER.exec(header);
  if (!match) {
    errors.push("La cabecera debe ser «tipo(ámbito)[!]: gitmoji título».");
    return { breaking: false };
  }
  const [, type = "", scope = "", bang = "", emoji = "", title = ""] = match;
  const breaking = bang === "!";
  if (!(TYPES as readonly string[]).includes(type)) {
    errors.push(`El tipo «${type}» no está en ESTANDARES §9 (${TYPES.join(", ")}).`);
  }
  if (!(SCOPES as readonly string[]).includes(scope)) {
    errors.push(`El ámbito «${scope}» no está en ESTANDARES §9 (${SCOPES.join(", ")}).`);
  }
  const plain = stripVariation(emoji);
  if (breaking && plain !== BREAKING_GITMOJI) {
    errors.push(`Con «!» el gitmoji debe ser ${BREAKING_GITMOJI}.`);
  } else if (!breaking && plain === BREAKING_GITMOJI) {
    errors.push(`El gitmoji ${BREAKING_GITMOJI} exige «!» tras el ámbito.`);
  } else if (!breaking && (TYPES as readonly string[]).includes(type)) {
    const allowed = GITMOJI[type as CommitType].map(stripVariation);
    if (!allowed.includes(plain)) {
      errors.push(`El gitmoji «${emoji}» no es válido para «${type}» (${allowed.join(" ")}).`);
    }
  }
  const first = title.charAt(0);
  if (first !== first.toLocaleLowerCase("es")) {
    errors.push("El título empieza en minúscula.");
  }
  if (title.endsWith(".")) {
    errors.push("El título no lleva punto final.");
  }
  return { breaking };
}

/** Devuelve los errores del mensaje; una lista vacía significa que es válido. */
export function checkCommitMessage(raw: string, comment = "#"): string[] {
  const errors: string[] = [];
  const lines = cleanup(raw, comment);
  const [header, separator, ...rest] = lines;
  if (header === undefined) return ["El mensaje está vacío."];

  const { breaking } = checkHeader(header, errors);
  if (separator !== "" && separator !== undefined) {
    errors.push("Tras la cabecera va una línea en blanco.");
  }
  const after = separator === "" || separator === undefined ? rest : [separator, ...rest];

  // Los pies empiezan en la primera línea «Clave: valor» conocida; lo anterior es el cuerpo.
  const footerStart = after.findIndex((line) => FOOTER.test(line));
  const bodyLines = footerStart === -1 ? after : after.slice(0, footerStart);
  const footerLines = footerStart === -1 ? [] : after.slice(footerStart);

  if (!bodyLines.some((line) => line.trim() !== "")) {
    errors.push("Falta el cuerpo: qué cambia y por qué, en viñetas.");
  }
  // Viñetas «- …»; una línea sangrada continúa la viñeta anterior.
  let inBullet = false;
  for (const line of bodyLines) {
    if (line.startsWith("- ")) inBullet = true;
    else if (line === "") inBullet = false;
    else if (!(inBullet && /^\s+\S/.test(line))) {
      errors.push(`El cuerpo va en viñetas «- …»: «${line.slice(0, 40)}».`);
      break;
    }
  }
  for (const line of bodyLines) {
    if (length(line) > BODY_LINE_MAX) {
      errors.push(
        `Una línea del cuerpo pasa de ${BODY_LINE_MAX} caracteres: «${line.slice(0, 40)}…».`,
      );
    }
  }

  const footers = new Map<string, string>();
  let current: string | undefined;
  for (const line of footerLines) {
    const match = FOOTER.exec(line);
    if (match) {
      const [, key = "", value = ""] = match;
      if (footers.has(key)) errors.push(`El pie «${key}» aparece más de una vez.`);
      footers.set(key, value);
      current = key;
    } else if (line.trim() === "") {
      current = undefined;
    } else if (current !== undefined) {
      footers.set(current, `${footers.get(current) ?? ""} ${line.trim()}`);
    } else {
      errors.push(`Línea fuera de lugar entre los pies: «${line.slice(0, 40)}».`);
    }
  }

  for (const key of ["Tests", "Revisión", "Refs"]) {
    const value = footers.get(key);
    if (value === undefined || value.trim() === "") errors.push(`Falta el pie «${key}:».`);
  }
  const review = footers.get("Revisión");
  if (review !== undefined && /\(\s*…\s*\)|\(\s*\.\.\.\s*\)/.test(review)) {
    errors.push("El pie «Revisión:» está sin rellenar.");
  } else if (review !== undefined && !/^Codex \(.+\)$/.test(review.trim())) {
    errors.push("El pie «Revisión:» tiene la forma «Codex (<resultado>)».");
  }
  const refs = footers.get("Refs");
  // Una tarea partida en el plan lleva letra: F1-T06a, F1-T06b.
  if (refs !== undefined && !/^F\d+-T\d{2}[a-z]?$/.test(refs.trim())) {
    errors.push(`El pie «Refs:» debe ser un id de tarea (F1-T06 o F1-T06a); es «${refs}».`);
  }
  const hasBreakingFooter = footers.has("BREAKING CHANGE");
  if (breaking && !hasBreakingFooter) {
    errors.push("Con «!» hace falta el pie «BREAKING CHANGE:» con qué se rompe y cómo migrar.");
  }
  if (!breaking && hasBreakingFooter) {
    errors.push("El pie «BREAKING CHANGE:» exige «!» tras el ámbito y el gitmoji 💥.");
  }
  return errors;
}

/** `core.commentChar` o su alias `core.commentString`: vale el último que se lea, como en git. */
function configuredComment(): string {
  try {
    const values = execFileSync(
      "git",
      ["config", "--get-regexp", "^core\\.comment(char|string)$"],
      {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      },
    );
    return values
      .trimEnd()
      .split("\n")
      .at(-1)!
      .replace(/^\S+ ?/, "");
  } catch {
    return ""; // git sale con 1 si no está puesto
  }
}

if (import.meta.main) {
  const file = process.argv[2];
  if (file === undefined) {
    console.error("Uso: bun scripts/check-commit-msg.ts <archivo del mensaje>");
    process.exit(2);
  }
  const raw = readFileSync(file, "utf8");
  const errors = checkCommitMessage(raw, commentPrefix(raw, configuredComment()));
  if (errors.length > 0) {
    console.error("Mensaje de commit rechazado (ESTANDARES §9):");
    for (const error of errors) console.error(`  - ${error}`);
    process.exit(1);
  }
}
