// Navegador y sistema de una sesión, según el `User-Agent` con el que se abrió. Solo orienta a quien
// mira la lista: el navegador dice lo que quiere, y lo que no se reconoce se dice así.
const BROWSERS = [
  // Casi todos dicen ser también Chrome y Safari: el más específico, antes.
  ["edge", /\bEdg(?:A|iOS)?\//],
  ["opera", /\bOPR\//],
  ["samsung", /\bSamsungBrowser\//],
  ["firefox", /\b(?:Firefox|FxiOS)\//],
  ["chrome", /\b(?:Chrome|CriOS)\//],
  ["safari", /\bVersion\/\S+.*\bSafari\//],
] as const;
const SYSTEMS = [
  ["windows", /\bWindows\b/],
  ["android", /\bAndroid\b/],
  ["iphone", /\biPhone\b/],
  ["ipad", /\biPad\b/],
  ["mac", /\bMacintosh\b/],
  ["chromeos", /\bCrOS\b/],
  ["linux", /\bLinux\b/],
] as const;

export type Browser = (typeof BROWSERS)[number][0] | "unknown";
export type System = (typeof SYSTEMS)[number][0] | "unknown";

/** `null` si no se reconoce nada. */
export function deviceOf(userAgent: string | null): { browser: Browser; system: System } | null {
  if (userAgent === null) return null;
  const browser = BROWSERS.find(([, pattern]) => pattern.test(userAgent))?.[0];
  const system = SYSTEMS.find(([, pattern]) => pattern.test(userAgent))?.[0];
  if (browser === undefined && system === undefined) return null;
  return { browser: browser ?? "unknown", system: system ?? "unknown" };
}
