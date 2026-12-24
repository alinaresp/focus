// Ningún token sale por pantalla (adv.cli.token-never-in-output).

/** Un token entero o a medias, lo pegara quien lo pegara y donde fuera, aunque el cursor de una
 * pregunta lo parta con colores. Queda su prefijo, que ya se ve en la web. */
const TOKENS = new RegExp(String.raw`(foco_pat_[\w-]{4})(?:(?:${"\u001b"}\[[\d;]*m)*[\w-])+`, "g");

export const withoutTokens = (text: string): string => text.replaceAll(TOKENS, "$1…");
