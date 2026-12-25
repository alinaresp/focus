// De qué IP son los límites por IP (TRD §9): la que escribe el proxy, nunca la que manda el cliente.
import { expect, test } from "bun:test";
import { forwardedIp } from "./ip";

const of = (value?: string) =>
  forwardedIp(new Headers(value === undefined ? {} : { "x-forwarded-for": value }));

test("la última: las anteriores las puede haber escrito el cliente", () => {
  expect(of("203.0.113.7")).toBe("203.0.113.7");
  expect(of("1.1.1.1, 203.0.113.7")).toBe("203.0.113.7");
  expect(of("1.1.1.1,2.2.2.2 , 203.0.113.7 ")).toBe("203.0.113.7");
});

test("de una IPv6, su red /64 con cualquier grafía; una IPv4 escrita como IPv6, entera", () => {
  const net = "2001:db8:1:2::/64";
  for (const ip of ["2001:db8:1:2::1", "2001:0DB8:1:2:ffff:0:0:9", "2001:db8:1:2:3:4:5:6"]) {
    expect(of(`9.9.9.9, ${ip}`)).toBe(net);
  }
  expect(of("2001:db8::1")).toBe("2001:db8:0:0::/64");
  expect(of("2001:db8:1:3::1")).not.toBe(net);
  expect(of("::ffff:203.0.113.7")).not.toBe(of("::ffff:203.0.113.8"));
});

test("sin cabecera, vacía o con basura no lanza", () => {
  for (const value of [undefined, "", " ", "1.1.1.1, "]) expect(of(value)).toBeNull();
  expect(of("x".repeat(500))).toHaveLength(64);
  expect(of(`:${"x".repeat(500)}`)).toHaveLength(64);
});
