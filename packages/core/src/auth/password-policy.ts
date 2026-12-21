// Política de contraseñas (PRD §6.1, FLUJO §1): de 12 a 128 caracteres y fuera de las formas más
// filtradas. La comprobación es local: ninguna contraseña, ni su hash, sale del servidor.

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

/**
 * Raíces de las contraseñas más repetidas en las filtraciones públicas, en inglés y en español.
 * Una contraseña que, quitando dígitos y símbolos, se reduce a una de ellas (o a varias seguidas)
 * se rechaza: `Password2024!`, `contraseña123456`, `qwertyqwerty`.
 */
const COMMON_ROOTS = [
  "password",
  "passw0rd",
  "pass",
  "contraseña",
  "contrasena",
  "clave",
  "qwerty",
  "qwertyuiop",
  "asdfgh",
  "asdfghjkl",
  "zxcvbn",
  "zxcvbnm",
  "azerty",
  "abc",
  "abcdef",
  "abcdefgh",
  "iloveyou",
  "teamo",
  "tequiero",
  "admin",
  "administrator",
  "administrador",
  "welcome",
  "bienvenido",
  "letmein",
  "monkey",
  "dragon",
  "master",
  "sunshine",
  "princess",
  "football",
  "futbol",
  "baseball",
  "superman",
  "batman",
  "shadow",
  "trustno",
  "secret",
  "secreto",
  "changeme",
  "default",
  "login",
  "user",
  "usuario",
  "hola",
  "holamundo",
  "hello",
  "helloworld",
  "foco",
  "test",
  "prueba",
] as const;

const ROOTS = new Set<string>(COMMON_ROOTS);
const LEET: Record<string, string> = {
  "0": "o",
  "1": "i",
  "3": "e",
  "4": "a",
  "5": "s",
  "7": "t",
  "8": "b",
  "@": "a",
  $: "s",
  "!": "i",
  "|": "l",
};
const KEYBOARD_ROWS = [
  "1234567890",
  "qwertyuiop",
  "asdfghjkl",
  "zxcvbnm",
  "abcdefghijklmnopqrstuvwxyz",
];

/** Motivo estable del rechazo; la interfaz lo traduce con sus mensajes. */
export type PasswordProblem = "too_short" | "too_long" | "too_common" | "contains_identity";

export interface PasswordContext {
  email?: string | undefined;
  handle?: string | undefined;
}

/** ¿Es `text` la repetición de un trozo más corto? (`abcabcabcabc`, `111111111111`). */
function isRepetition(text: string): boolean {
  for (let size = 1; size <= text.length / 2; size++) {
    if (text.length % size === 0 && text.slice(0, size).repeat(text.length / size) === text) {
      return true;
    }
  }
  return false;
}

/** ¿Es `text` un tramo seguido de una fila del teclado o del abecedario, en un sentido u otro? */
function isRun(text: string): boolean {
  if (text.length < 4) return false;
  return KEYBOARD_ROWS.some((row) => {
    const reversed = [...row].reverse().join("");
    // Las filas se repiten para cubrir tramos que dan la vuelta (`7890123456`).
    return (row + row).includes(text) || (reversed + reversed).includes(text);
  });
}

/** ¿Se puede partir `text` entera en raíces comunes? (`passwordpassword`, `adminqwerty`). */
function isMadeOfRoots(text: string): boolean {
  if (text === "") return false;
  const reachable = Array.from({ length: text.length + 1 }, (_, index) => index === 0);
  for (let end = 1; end <= text.length; end++) {
    for (let start = 0; start < end && !reachable[end]; start++) {
      if (reachable[start] && ROOTS.has(text.slice(start, end))) reachable[end] = true;
    }
  }
  return reachable[text.length] === true;
}

/**
 * Devuelve el problema de la contraseña o `null` si vale. Cuenta caracteres, no unidades UTF-16,
 * para que una contraseña con emojis o acentos mida lo que ve quien la escribe.
 */
export function checkPassword(
  password: string,
  context: PasswordContext = {},
): PasswordProblem | null {
  const length = [...password].length;
  if (length < PASSWORD_MIN_LENGTH) return "too_short";
  if (length > PASSWORD_MAX_LENGTH) return "too_long";

  const lower = password.normalize("NFKC").toLowerCase();
  const letters = lower.replace(/[^\p{L}]/gu, "");
  // Sin dígitos ni símbolos en los extremos y con las sustituciones típicas deshechas:
  // `P4ssw0rd2024!` → `password`.
  const core = lower.replace(/^[\d\s\p{P}\p{S}]+|[\d\s\p{P}\p{S}]+$/gu, "");
  const unleet = [...core]
    .map((char) => LEET[char] ?? char)
    .join("")
    .replace(/[^\p{L}]/gu, "");
  const compact = lower.replace(/[\s\p{P}\p{S}]/gu, "");
  if (
    // La repetición se mira antes de quitar símbolos: `!!!!!!!!!!!!` también es repetición.
    isRepetition(lower) ||
    isRepetition(compact) ||
    isRun(compact) ||
    isMadeOfRoots(letters) ||
    isMadeOfRoots(unleet) ||
    // Raíz o tramo común seguido o precedido solo de dígitos y símbolos: `Qwerty1234567!`.
    (letters !== "" && (isRun(letters) || isRepetition(letters)) && letters.length <= 6) ||
    /^\d+$/.test(compact)
  ) {
    return "too_common";
  }

  // Se compara ya normalizado: un handle como `___` se queda en nada y no cuenta.
  const identities = [context.email?.split("@")[0], context.handle]
    .map((value) =>
      value
        ?.normalize("NFKC")
        .toLowerCase()
        .replace(/[\s\p{P}\p{S}]/gu, ""),
    )
    .filter((value): value is string => value !== undefined && value.length >= 3);
  if (identities.some((identity) => compact.includes(identity))) {
    return "contains_identity";
  }
  return null;
}
