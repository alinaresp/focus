// El CLI contra la API de verdad, en el mismo proceso: su `fetch` es el manejador HTTP sobre una base
// de prueba. Guarda todo lo que sale por pantalla y todo lo que se pide.
import { createApiHandler } from "@foco/api";
import { createLogger, type Scope } from "@foco/core";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTestDb, type TestDb } from "../../core/test/db";
import { createWorld, type World } from "../../core/test/fixtures/world";
import { session } from "../../core/test/invitations";
import { issueToken } from "../../core/test/tokens";
import type { Io } from "../src/io";
import type { Notice } from "../src/notify";
import { run } from "../src/run";
import { fakeScreen } from "./screen";

export const URL_FOCO = "https://foco.test";
const UNLIMITED = { consume: async () => {}, ensureWithin: async () => {} };

/** `db`: otra que no sea PGlite, para lo que necesita varias conexiones. `unlimited`: sin límites de
 * tasa, que taparían lo que contesta cada llamada. */
export async function setUp(options: { db?: TestDb; unlimited?: boolean } = {}) {
  const db = options.db ?? (await createTestDb());
  const world = await createWorld(db);
  const handler = createApiHandler({
    services: {
      db,
      appUrl: URL_FOCO,
      signupEmails: [],
      mailer: { invitation: async () => {}, ownershipTransfer: async () => {} },
    },
    readSession: async () => null,
    log: createLogger({ service: "test", level: "silent" }),
    ...(options.unlimited === true ? { limiter: UNLIMITED, invalidTokens: UNLIMITED } : {}),
  });
  const root = await mkdtemp(join(tmpdir(), "foco-cli-"));

  const issue = async (
    who: keyof World["people"],
    scopes: Scope[] = ["read", "write", "pomodoro"],
  ) =>
    issueToken(db, {
      actor: session(world.people[who]),
      name: "CLI",
      scopes,
      expiresInDays: null,
    });

  /** Un equipo: su configuración y lo que ha salido por su pantalla. */
  function machine(options: Partial<Io> & { stdin?: string } = {}) {
    const seen = {
      out: "",
      err: "",
      requests: [] as Request[],
      bells: 0,
      notices: [] as Notice[],
    };
    const io: Io = {
      env: {},
      outTty: true,
      inTty: false,
      interactive: false,
      out: (text) => void (seen.out += text),
      err: (text) => void (seen.err += text),
      readStdin: async () => options.stdin ?? "",
      input: async function* () {},
      askSecret: async () => null,
      askText: async () => null,
      confirm: async () => false,
      now: () => performance.now(),
      // Las esperas de verdad son de segundos.
      sleep: () => Bun.sleep(5),
      screen: fakeScreen().screen,
      onInterrupt: () => () => {},
      bell: () => void (seen.bells += 1),
      notify: async (notice) => void seen.notices.push(notice),
      configDir: join(root, crypto.randomUUID()),
      fetch: async (request) => {
        seen.requests.push(request.clone());
        return handler(request);
      },
      ...options,
    };
    const foco = async (...argv: string[]) => {
      seen.out = "";
      seen.err = "";
      const code = await run(argv, io);
      return { code, out: seen.out, err: seen.err };
    };
    return { io, seen, foco };
  }

  /** Un equipo donde ya se entró. */
  async function loggedIn(who: keyof World["people"], scopes?: Scope[], options: Partial<Io> = {}) {
    const { value, token } = await issue(who, scopes);
    const made = machine({ ...options, stdin: `${value}\n` });
    const { code, err } = await made.foco("auth", "login", "--url", URL_FOCO);
    if (code !== 0) throw new Error(`no se pudo entrar: ${err}`);
    return { ...made, value, tokenId: token.tokenId };
  }

  return {
    db,
    world,
    handler,
    issue,
    machine,
    loggedIn,
    tearDown: async () => {
      await db.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}
