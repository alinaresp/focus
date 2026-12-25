// web.security-headers (F2-T14k): la política de contenido de cada página y las cabeceras fijas.
import { expect, test } from "bun:test";
import { newNonce, pagePolicy } from "./security-headers";

const directives = (policy: string) =>
  new Map(
    policy.split("; ").map((directive) => {
      const [name, ...values] = directive.split(" ");
      return [name!, values] as const;
    }),
  );
const PRODUCTION = { development: false, appUrl: "https://foco.test", wsUrl: undefined };

test("web.security-headers: solo ejecuta los scripts con el nonce, y nadie enmarca la página", () => {
  const policy = directives(pagePolicy("abc", PRODUCTION));
  expect(policy.get("default-src")).toEqual(["'self'"]);
  expect(policy.get("script-src")).toEqual(["'self'", "'nonce-abc'", "'strict-dynamic'"]);
  expect(policy.get("style-src")).toEqual(["'self'", "'nonce-abc'"]);
  for (const none of ["object-src", "frame-src", "base-uri", "frame-ancestors"]) {
    expect(policy.get(none)).toEqual(["'none'"]);
  }
  expect(policy.has("upgrade-insecure-requests")).toBe(true);
});

test("web.security-headers: lo que solo vale en desarrollo no sale de ahí", () => {
  expect(pagePolicy("abc", PRODUCTION)).not.toContain("unsafe-eval");
  const local = pagePolicy("abc", {
    development: true,
    appUrl: "http://localhost:3000",
    wsUrl: "ws://localhost:3001/ws",
  });
  expect(local).toContain("'unsafe-eval'");
  // Sin HTTPS, pedir los recursos por HTTPS dejaría la página sin ellos.
  expect(local).not.toContain("upgrade-insecure-requests");
});

test.each([
  ["https://foco.test", undefined, "wss://foco.test"],
  ["https://foco.test", "/ws", "wss://foco.test"],
  ["https://foco.test", "wss://vivo.foco.test/ws", "wss://vivo.foco.test"],
  ["http://localhost:3000", "ws://localhost:3001/ws", "ws://localhost:3001"],
])("web.security-headers: %s con %p conecta con %s", (appUrl, wsUrl, origin) => {
  const policy = directives(pagePolicy("abc", { development: false, appUrl, wsUrl }));
  expect(policy.get("connect-src")).toEqual(["'self'", origin]);
});

test("cada nonce es otro, y con la forma que Next reconoce", () => {
  const nonces = new Set(Array.from({ length: 100 }, newNonce));
  expect(nonces.size).toBe(100);
  for (const nonce of nonces) expect(nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/);
});
