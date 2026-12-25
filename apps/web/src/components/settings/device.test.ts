import { expect, test } from "bun:test";
import { deviceOf } from "./device";

const APPLE = "AppleWebKit/605.1.15 (KHTML, like Gecko)";
const CHROMIUM = "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0";

test.each([
  [`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${CHROMIUM} Safari/537.36`, "chrome", "windows"],
  [`Mozilla/5.0 (Windows NT 10.0) ${CHROMIUM} Safari/537.36 Edg/140.0`, "edge", "windows"],
  [`Mozilla/5.0 (X11; Linux x86_64) ${CHROMIUM} Safari/537.36 OPR/120.0`, "opera", "linux"],
  [
    `Mozilla/5.0 (Linux; Android 15) ${CHROMIUM} SamsungBrowser/28.0 Mobile Safari/537.36`,
    "samsung",
    "android",
  ],
  ["Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0", "firefox", "linux"],
  [
    `Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) ${APPLE} Version/19.0 Mobile/15E148 Safari/604.1`,
    "safari",
    "iphone",
  ],
  [
    `Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) ${APPLE} CriOS/140.0 Mobile/15E148 Safari/604.1`,
    "chrome",
    "iphone",
  ],
  [
    `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${APPLE} Version/19.0 Safari/605.1.15`,
    "safari",
    "mac",
  ],
  [`Mozilla/5.0 (X11; CrOS x86_64 15000.0) ${CHROMIUM} Safari/537.36`, "chrome", "chromeos"],
])("%s", (userAgent, browser, system) => {
  expect(deviceOf(userAgent)).toEqual({ browser, system } as ReturnType<typeof deviceOf>);
});

test("lo que no se reconoce no se inventa", () => {
  expect(deviceOf(null)).toBeNull();
  expect(deviceOf("curl/8.0")).toBeNull();
  expect(deviceOf("Algo raro (Windows)")).toEqual({ browser: "unknown", system: "windows" });
});
