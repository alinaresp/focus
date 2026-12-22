// Texto visible de una línea (nombres de cuentas y workspaces): lo comparten los esquemas de
// entrada y la validación de Better Auth.

/** Controles (incluidos ANSI y NUL), separadores de línea y todas las marcas de dirección
 * (`Bidi_Control`: U+061C, U+200E, U+200F, U+202A–U+202E, U+2066–U+2069), que permiten falsear en
 * pantalla o en la terminal lo que se muestra. */
const CONTROL_OR_DIRECTION = /[\p{Cc}\p{Bidi_Control}\u2028\u2029]/u;

export function hasControlOrDirection(value: string): boolean {
  return CONTROL_OR_DIRECTION.test(value);
}
