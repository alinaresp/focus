import { expect, test } from "bun:test";
import { BUSY_DIGEST, pageProblem } from "./page-problem";

test("distingue un límite agotado de un fallo, y solo enseña el código del servidor", () => {
  const withDigest = (digest: unknown) => Object.assign(new Error("detalle interno"), { digest });
  expect(pageProblem(withDigest(BUSY_DIGEST))).toEqual({ busy: true, code: null });
  expect(pageProblem(withDigest("12345"))).toEqual({ busy: false, code: "12345" });
  for (const error of [new Error("detalle interno"), withDigest(7), withDigest(""), null, "x"]) {
    expect(pageProblem(error)).toEqual({ busy: false, code: null });
  }
});
