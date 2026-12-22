// env.missing-variable-fails-fast: sin una variable obligatoria, el servicio no arranca y la nombra.
import { describe, expect, test } from "bun:test";
import { DEV_AUTH_SECRET, EnvError, loadEnv } from "./env";

const secret = "s".repeat(32);
const base = {
  DATABASE_URL: "postgres://foco:foco@postgres:5432/foco",
  APP_URL: "http://localhost:3000",
  BETTER_AUTH_SECRET: secret,
  EMAIL_FROM: "Foco <foco@ejemplo.com>",
  FOCO_SIGNUP_EMAILS: "ana@ejemplo.com, Luis@Ejemplo.com",
};

const errorOf = (fn: () => unknown): EnvError => {
  try {
    fn();
  } catch (error) {
    if (error instanceof EnvError) return error;
    throw error;
  }
  throw new Error("se esperaba un EnvError");
};

describe("env.missing-variable-fails-fast", () => {
  for (const name of Object.keys(base)) {
    test(`web sin ${name} falla y la nombra`, () => {
      const env: Record<string, string> = { ...base };
      delete env[name];
      expect(errorOf(() => loadEnv("web", env)).message).toContain(name);
    });
  }

  test("una variable vacía cuenta como ausente", () => {
    expect(errorOf(() => loadEnv("worker", { ...base, DATABASE_URL: "" })).message).toContain(
      "DATABASE_URL",
    );
  });

  test("nombra todas las que faltan a la vez", () => {
    const message = errorOf(() => loadEnv("worker", {})).message;
    for (const name of ["DATABASE_URL", "APP_URL", "BETTER_AUTH_SECRET", "EMAIL_FROM"]) {
      expect(message).toContain(name);
    }
  });

  test("el mensaje no repite el valor de un secreto inválido", () => {
    const leaked = "corto-pero-secreto";
    const message = errorOf(() => loadEnv("web", { ...base, BETTER_AUTH_SECRET: leaked })).message;
    expect(message).toContain("BETTER_AUTH_SECRET");
    expect(message).not.toContain(leaked);
  });

  test("migrate solo necesita DATABASE_URL", () => {
    expect(loadEnv("migrate", { DATABASE_URL: base.DATABASE_URL }).DATABASE_URL).toBe(
      base.DATABASE_URL,
    );
  });

  test("migrate no lee FOCO_ENV: un valor inválido no lo detiene", () => {
    const env = loadEnv("migrate", { DATABASE_URL: base.DATABASE_URL, FOCO_ENV: "staging" });
    expect(env.DATABASE_URL).toBe(base.DATABASE_URL);
    expect("FOCO_ENV" in env).toBe(false);
    expect(() => loadEnv("web", { ...base, FOCO_ENV: "staging" })).toThrow(EnvError);
  });

  test("el worker no exige FOCO_SIGNUP_EMAILS", () => {
    const { FOCO_SIGNUP_EMAILS: _omit, ...worker } = base;
    expect(loadEnv("worker", worker).WORKER_PORT).toBe(3001);
  });

  test("RESEND_API_KEY es obligatoria en producción", () => {
    const message = errorOf(() => loadEnv("web", { ...base, FOCO_ENV: "production" })).message;
    expect(message).toContain("RESEND_API_KEY");
    const prod = loadEnv("web", { ...base, FOCO_ENV: "production", RESEND_API_KEY: "re_x" });
    expect(prod.FOCO_ENV).toBe("production");
  });

  test("el secreto de .env.example no vale en producción", async () => {
    const example = await Bun.file(new URL("../../../.env.example", import.meta.url)).text();
    expect(example).toContain(`BETTER_AUTH_SECRET=${DEV_AUTH_SECRET}\n`);
    const prod = { ...base, FOCO_ENV: "production", RESEND_API_KEY: "re_x" };
    expect(
      errorOf(() => loadEnv("web", { ...prod, BETTER_AUTH_SECRET: DEV_AUTH_SECRET })).message,
    ).toContain("BETTER_AUTH_SECRET");
    expect(
      errorOf(() => loadEnv("web", { ...prod, BETTER_AUTH_SECRET: ` ${DEV_AUTH_SECRET}\t` }))
        .message,
    ).toContain("BETTER_AUTH_SECRET");
    expect(loadEnv("web", { ...base, BETTER_AUTH_SECRET: DEV_AUTH_SECRET }).FOCO_ENV).toBe(
      "development",
    );
  });

  test("APP_URL es un origen y se devuelve en forma canónica", () => {
    expect(loadEnv("web", { ...base, APP_URL: "https://foco.example:443" }).APP_URL).toBe(
      "https://foco.example",
    );
    expect(loadEnv("web", { ...base, APP_URL: "https://foco.example/" }).APP_URL).toBe(
      "https://foco.example",
    );
    for (const bad of ["https://foco.example/app", "https://foco.example/?x=1", "no es url"]) {
      expect(errorOf(() => loadEnv("web", { ...base, APP_URL: bad })).message).toContain("APP_URL");
    }
  });

  test("WORKER_URL es un origen http(s), localhost:3001 por defecto", () => {
    expect(loadEnv("web", base).WORKER_URL).toBe("http://localhost:3001");
    expect(loadEnv("web", { ...base, WORKER_URL: "http://worker:3001/" }).WORKER_URL).toBe(
      "http://worker:3001",
    );
    for (const bad of ["http://worker:3001/health", "ws://worker:3001", "worker:3001"]) {
      expect(errorOf(() => loadEnv("web", { ...base, WORKER_URL: bad })).message).toContain(
        "WORKER_URL",
      );
    }
  });

  test("WS_PUBLIC_URL relativo no puede llevar a otro host", () => {
    for (const bad of [
      "/\\otro.com/ws",
      "/\t/otro.com/ws",
      "/ws\u0000",
      "/ws#debug",
      "wss://foco.example/ws#x",
    ]) {
      expect(errorOf(() => loadEnv("web", { ...base, WS_PUBLIC_URL: bad })).message).toContain(
        "WS_PUBLIC_URL",
      );
    }
    expect(loadEnv("web", { ...base, WS_PUBLIC_URL: "/api/ws" }).WS_PUBLIC_URL).toBe("/api/ws");
  });

  test("EMAIL_FROM es una dirección de envío", () => {
    expect(loadEnv("web", { ...base, EMAIL_FROM: "foco@foco.example" }).EMAIL_FROM).toBe(
      "foco@foco.example",
    );
    expect(loadEnv("web", { ...base, EMAIL_FROM: "Foco <foco@foco.example>" }).EMAIL_FROM).toBe(
      "Foco <foco@foco.example>",
    );
    for (const bad of ["Foco", "Foco <no-es-correo>"]) {
      expect(errorOf(() => loadEnv("web", { ...base, EMAIL_FROM: bad })).message).toContain(
        "EMAIL_FROM",
      );
    }
  });

  test("RESEND_API_KEY es obligatoria con NODE_ENV=production y sin FOCO_ENV", () => {
    expect(errorOf(() => loadEnv("worker", { ...base, NODE_ENV: "production" })).message).toContain(
      "RESEND_API_KEY",
    );
  });
});

describe("FOCO_ENV efectivo (TRD D30)", () => {
  test("sin FOCO_ENV ni NODE_ENV es development", () => {
    expect(loadEnv("web", base).FOCO_ENV).toBe("development");
  });
  test("NODE_ENV=production sin FOCO_ENV es production", () => {
    expect(loadEnv("web", { ...base, NODE_ENV: "production", RESEND_API_KEY: "x" }).FOCO_ENV).toBe(
      "production",
    );
  });
  test("FOCO_ENV=test gana a NODE_ENV=production y no exige Resend", () => {
    expect(loadEnv("web", { ...base, NODE_ENV: "production", FOCO_ENV: "test" }).FOCO_ENV).toBe(
      "test",
    );
  });
  test("un FOCO_ENV desconocido falla", () => {
    expect(errorOf(() => loadEnv("web", { ...base, FOCO_ENV: "staging" })).message).toContain(
      "FOCO_ENV",
    );
  });
});

describe("valores", () => {
  test("FOCO_SIGNUP_EMAILS se normaliza a una lista en minúsculas", () => {
    expect(loadEnv("web", base).FOCO_SIGNUP_EMAILS).toEqual([
      "ana@ejemplo.com",
      "luis@ejemplo.com",
    ]);
  });
  test("un email inválido en la lista falla", () => {
    expect(
      errorOf(() => loadEnv("web", { ...base, FOCO_SIGNUP_EMAILS: "ana@ejemplo.com, nadie" }))
        .message,
    ).toContain("FOCO_SIGNUP_EMAILS");
  });
  test("las opcionales vacías (VAR= en un .env) se aceptan y toman su valor por defecto", () => {
    const env = loadEnv("worker", {
      ...base,
      SENTRY_DSN: "",
      RESEND_API_KEY: "",
      WS_PATH: "",
      WORKER_PORT: "",
      LOG_LEVEL: "",
      ATTACHMENTS_DIR: "",
    });
    expect(env.SENTRY_DSN).toBeUndefined();
    expect(env.RESEND_API_KEY).toBeUndefined();
    expect(env.WS_PATH).toBe("/ws");
    expect(env.WORKER_PORT).toBe(3001);
  });
  test(".env.example vale para los tres servicios", async () => {
    const text = await Bun.file(new URL("../../../.env.example", import.meta.url)).text();
    const source = Object.fromEntries(
      text
        .split("\n")
        .filter((line) => line !== "" && !line.startsWith("#"))
        .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
    );
    for (const service of ["web", "worker"] as const) {
      expect(loadEnv(service, source).FOCO_ENV).toBe("development");
    }
    expect(loadEnv("migrate", source).DATABASE_URL).toBe(String(source["DATABASE_URL"]));
  });
  test("valores por defecto", () => {
    const env = loadEnv("worker", base);
    expect(env.WS_PATH).toBe("/ws");
    expect(env.LOG_LEVEL).toBe("info");
    expect(env.ATTACHMENTS_DIR).toBe("/data/attachments");
  });
  test("un puerto fuera de rango falla", () => {
    expect(errorOf(() => loadEnv("worker", { ...base, WORKER_PORT: "70000" })).message).toContain(
      "WORKER_PORT",
    );
  });
  test("WS_PUBLIC_URL: ruta del mismo origen o URL ws/wss", () => {
    expect(loadEnv("web", { ...base, WS_PUBLIC_URL: "/ws" }).WS_PUBLIC_URL).toBe("/ws");
    expect(
      loadEnv("web", { ...base, WS_PUBLIC_URL: "wss://foco.ejemplo.com/ws" }).WS_PUBLIC_URL,
    ).toBe("wss://foco.ejemplo.com/ws");
    expect(loadEnv("web", base).WS_PUBLIC_URL).toBe("/ws");
    for (const bad of [
      "ws",
      "//otro.com/ws",
      "http://foco.ejemplo.com/ws",
      "javascript:alert(1)",
      "ws:sin-host",
      "wss://foco.example:abc/ws",
    ]) {
      expect(errorOf(() => loadEnv("web", { ...base, WS_PUBLIC_URL: bad })).message).toContain(
        "WS_PUBLIC_URL",
      );
    }
  });
  test("DATABASE_URL necesita host", () => {
    for (const bad of ["postgres:mydb", "postgres://", "mysql://foco@db/foco"]) {
      expect(errorOf(() => loadEnv("migrate", { DATABASE_URL: bad })).message).toContain(
        "DATABASE_URL",
      );
    }
  });
  test("WS_PATH es un pathname que empieza por /", () => {
    for (const bad of [
      "ws",
      "/ws#debug",
      "/ws?x=1",
      "/w s",
      "/ws\\x",
      "/socket/../ws",
      "/./ws",
      "//",
      "//x/ws",
    ]) {
      expect(errorOf(() => loadEnv("worker", { ...base, WS_PATH: bad })).message).toContain(
        "WS_PATH",
      );
    }
    expect(loadEnv("worker", { ...base, WS_PATH: "/" }).WS_PATH).toBe("/");
  });
});

describe("al arrancar un proceso", () => {
  test("sale con 1 y nombra la variable antes de hacer nada más", () => {
    const script = `import { loadEnvOrExit } from "./env"; loadEnvOrExit("worker"); console.log("ARRANCADO");`;
    const result = Bun.spawnSync(["bun", "-e", script], {
      cwd: import.meta.dir,
      env: { PATH: process.env["PATH"] ?? "", ...base, DATABASE_URL: "" },
      stderr: "pipe",
      stdout: "pipe",
    });
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain("DATABASE_URL");
    expect(result.stdout.toString()).not.toContain("ARRANCADO");
  });
});
