import { describe, expect, test } from "bun:test";
import { createMailer } from "./mailer";
import type { RenderedEmail } from "./render";
import {
  chooseTransport,
  EmailSendError,
  RESEND_API_URL,
  type ResendClient,
  resendTransport,
} from "./transport";

const FROM = "Foco <no-responder@foco.test>";
// Clave falsa, compuesta para no parecer un secreto real.
const FAKE_KEY = ["re", "prueba"].join("_");

function fakeResend(result: Awaited<ReturnType<ResendClient["emails"]["send"]>>) {
  const sent: Parameters<ResendClient["emails"]["send"]>[0][] = [];
  const client: ResendClient = {
    emails: {
      send: async (payload) => {
        sent.push(payload);
        return result;
      },
    },
  };
  return { client, sent };
}

function memoryMailbox() {
  const saved: RenderedEmail[] = [];
  return { saved, store: { save: async (email: RenderedEmail) => void saved.push(email) } };
}

describe("transporte según FOCO_ENV", () => {
  test("producción sin RESEND_API_KEY no arranca y nombra la variable; nunca usa el buzón", () => {
    let mailboxAsked = false;
    for (const key of [undefined, "", "   "]) {
      expect(() =>
        chooseTransport({
          focoEnv: "production",
          resendApiKey: key,
          from: FROM,
          mailbox: () => {
            mailboxAsked = true;
            return memoryMailbox().store;
          },
        }),
      ).toThrow(/RESEND_API_KEY/);
    }
    expect(mailboxAsked).toBe(false);
  });

  test("producción con clave envía por Resend", () => {
    const transport = chooseTransport({
      focoEnv: "production",
      resendApiKey: FAKE_KEY,
      from: FROM,
      mailbox: () => {
        throw new Error("el buzón no debe crearse en producción");
      },
      resendClient: fakeResend({ data: { id: "1" }, error: null }).client,
    });
    expect(transport.kind).toBe("resend");
  });

  test("development sin clave: buzón; con clave: Resend", () => {
    const mailbox = memoryMailbox();
    expect(
      chooseTransport({
        focoEnv: "development",
        resendApiKey: undefined,
        from: FROM,
        mailbox: () => mailbox.store,
      }).kind,
    ).toBe("mailbox");
    expect(
      chooseTransport({
        focoEnv: "development",
        resendApiKey: FAKE_KEY,
        from: FROM,
        mailbox: () => mailbox.store,
        resendClient: fakeResend({ data: { id: "1" }, error: null }).client,
      }).kind,
    ).toBe("resend");
  });

  test("test usa siempre el buzón, aunque el .env traiga RESEND_API_KEY", () => {
    const resend = fakeResend({ data: { id: "1" }, error: null });
    const transport = chooseTransport({
      focoEnv: "test",
      resendApiKey: FAKE_KEY,
      from: FROM,
      mailbox: () => memoryMailbox().store,
      resendClient: resend.client,
    });
    expect(transport.kind).toBe("mailbox");
  });

  test("el mismo código decide distinto según el entorno con el que arranca", async () => {
    const decide = (focoEnv: "test" | "production") => {
      try {
        return chooseTransport({
          focoEnv,
          resendApiKey: undefined,
          from: FROM,
          mailbox: () => memoryMailbox().store,
        }).kind;
      } catch {
        return "no arranca";
      }
    };
    expect(decide("test")).toBe("mailbox");
    expect(decide("production")).toBe("no arranca");
  });
});

describe("envío", () => {
  test("el buzón guarda asunto, HTML y texto con el destinatario en minúsculas", async () => {
    const mailbox = memoryMailbox();
    const mailer = createMailer(
      chooseTransport({
        focoEnv: "test",
        resendApiKey: undefined,
        from: FROM,
        mailbox: () => mailbox.store,
      }),
    );
    await mailer.verifyEmail({
      to: "Ana@Foco.test",
      name: "Ana",
      url: "https://foco.test/verificar?token=t",
    });
    expect(mailbox.saved).toHaveLength(1);
    expect(mailbox.saved[0]).toMatchObject({ kind: "verify-email", to: "ana@foco.test" });
    expect(mailbox.saved[0]!.text).toContain("https://foco.test/verificar?token=t");
  });

  test("Resend recibe remitente, un solo destinatario, HTML y texto", async () => {
    const resend = fakeResend({ data: { id: "1" }, error: null });
    const mailer = createMailer(
      resendTransport({ apiKey: FAKE_KEY, from: FROM, client: resend.client }),
    );
    await mailer.resetPassword({ to: "eva@foco.test", name: "Eva", url: "https://foco.test/r/x" });
    expect(resend.sent).toHaveLength(1);
    expect(resend.sent[0]).toMatchObject({ from: FROM, to: ["eva@foco.test"] });
    expect(resend.sent[0]!.html).toContain("https://foco.test/r/x");
    expect(resend.sent[0]!.text).toContain("https://foco.test/r/x");
  });

  test("un rechazo de Resend falla sin copiar su mensaje (puede llevar direcciones o claves)", async () => {
    const resend = fakeResend({
      data: null,
      error: {
        name: "validation_error",
        statusCode: 422,
        message: `bad key ${FAKE_KEY} for eva@foco.test`,
      } as {
        name: string;
        statusCode: number;
      },
    });
    const mailer = createMailer(
      resendTransport({ apiKey: FAKE_KEY, from: FROM, client: resend.client }),
    );
    const failure = await mailer
      .resetPassword({ to: "eva@foco.test", name: "Eva", url: "https://foco.test/r/x" })
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(EmailSendError);
    expect((failure as EmailSendError).statusCode).toBe(422);
    expect(String((failure as Error).message)).not.toContain(FAKE_KEY);
    expect(String((failure as Error).message)).not.toContain("eva@foco.test");
  });

  test("un error de Resend con forma inesperada no se copia: motivo fijo y sin estado", async () => {
    const cases: [unknown, string, number | null][] = [
      [{ name: "validation_error", statusCode: 422 }, "validation_error", 422],
      [{ name: `eva@foco.test ${FAKE_KEY}`, statusCode: 422 }, "unknown_error", 422],
      [{ name: 42, statusCode: "500" }, "unknown_error", null],
      [{ name: "rate_limit_exceeded", statusCode: 4290 }, "rate_limit_exceeded", null],
      [{ name: "rate_limit_exceeded", statusCode: 429.5 }, "rate_limit_exceeded", null],
      [{ name: "__proto__" }, "unknown_error", null],
      ["texto suelto", "unknown_error", null],
    ];
    for (const [error, reason, statusCode] of cases) {
      const resend = fakeResend({ data: null, error } as never);
      const transport = resendTransport({ apiKey: FAKE_KEY, from: FROM, client: resend.client });
      const failure = await transport
        .send({
          to: "eva@foco.test",
          subject: "s",
          html: "<p>h</p>",
          text: "t",
          kind: "verify-email",
        })
        .catch((caught: unknown) => caught);
      expect(failure).toBeInstanceOf(EmailSendError);
      expect((failure as EmailSendError).reason).toBe(reason);
      expect((failure as EmailSendError).statusCode).toBe(statusCode);
      expect((failure as Error).message).not.toContain("eva@foco.test");
    }
  });

  test("un fallo de red del cliente también sale como EmailSendError sin detalles", async () => {
    const client: ResendClient = {
      emails: {
        send: async () => {
          throw new Error(`socket hang up ${FAKE_KEY}`);
        },
      },
    };
    const mailer = createMailer(resendTransport({ apiKey: FAKE_KEY, from: FROM, client }));
    const failure = await mailer
      .verifyEmail({ to: "eva@foco.test", name: "Eva", url: "https://foco.test/v" })
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(EmailSendError);
    expect(String((failure as Error).message)).not.toContain(FAKE_KEY);
  });

  test("con RESEND_DEBUG=true el transporte de Resend no arranca (el SDK registraría datos)", () => {
    const previous = process.env["RESEND_DEBUG"];
    process.env["RESEND_DEBUG"] = "true";
    try {
      expect(() => resendTransport({ apiKey: FAKE_KEY, from: FROM })).toThrow(/RESEND_DEBUG/);
    } finally {
      if (previous === undefined) delete process.env["RESEND_DEBUG"];
      else process.env["RESEND_DEBUG"] = previous;
    }
  });

  test("una RESEND_BASE_URL heredada no desvía los envíos: siempre la API oficial", async () => {
    const previousUrl = process.env["RESEND_BASE_URL"];
    const previousFetch = globalThis.fetch;
    const requested: string[] = [];
    process.env["RESEND_BASE_URL"] = "https://atacante.test";
    globalThis.fetch = (async (input: string | URL | Request) => {
      requested.push(input instanceof Request ? input.url : String(input));
      return new Response(JSON.stringify({ id: "1" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    try {
      const mailer = createMailer(resendTransport({ apiKey: FAKE_KEY, from: FROM }));
      await mailer.verifyEmail({ to: "eva@foco.test", name: "Eva", url: "https://foco.test/v" });
    } finally {
      globalThis.fetch = previousFetch;
      if (previousUrl === undefined) delete process.env["RESEND_BASE_URL"];
      else process.env["RESEND_BASE_URL"] = previousUrl;
    }
    expect(requested).toHaveLength(1);
    expect(requested[0]!.startsWith(`${RESEND_API_URL}/`)).toBe(true);
  });

  test("una respuesta sin id de mensaje es un fallo, no un envío", async () => {
    for (const result of [
      { data: null, error: null },
      { data: {}, error: null },
      { data: { id: "" }, error: null },
    ]) {
      const resend = fakeResend(result);
      const mailer = createMailer(
        resendTransport({ apiKey: FAKE_KEY, from: FROM, client: resend.client }),
      );
      const failure = await mailer
        .verifyEmail({ to: "eva@foco.test", name: "Eva", url: "https://foco.test/v" })
        .catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(EmailSendError);
    }
  });
});
