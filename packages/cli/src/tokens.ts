// Ningún token sale por pantalla (adv.cli.token-never-in-output).

/** Lo que puede partir un token sin que se note al verlo: colores y otros caracteres de control. */
const HIDDEN = String.raw`(?:\u001b\[[\d;?]*[A-Za-z]|(?!\n)[\p{Cc}\p{Bidi_Control}])*`;
const PREFIX = "foco_pat_";
/** Un token entero o a medias, lo pegara quien lo pegara y donde fuera. Quedan sus cuatro primeros
 * caracteres, que ya se ven en la web. */
const TOKENS = new RegExp(
  [...PREFIX].map((char) => char + HIDDEN).join("") +
    String.raw`((?:[\w\-]${HIDDEN}){4})(?:${HIDDEN}[\w\-])+`,
  "gu",
);
const CONTROLS = new RegExp(HIDDEN.slice(0, -1), "gu");

export const withoutTokens = (text: string): string =>
  text.replaceAll(TOKENS, (_, start: string) => `${PREFIX}${start.replaceAll(CONTROLS, "")}…`);
