// Con qué servidor, token y workspace habla cada comando: las variables `FOCO_*` mandan sobre lo
// guardado (TRD §10).
import type { AppRouter } from "@foco/api";
import type { Scope } from "@foco/core/token-forms";
import { workspaceKey } from "@foco/core/workspace-forms";
import { createTRPCClient, httpLink } from "@trpc/client";
import type { inferRouterOutputs } from "@trpc/server";
import { loadCredentials } from "./credentials";
import { CliError, EXIT, fromApi, fromReason } from "./errors";
import type { Io } from "./io";

const TOKEN = /^foco_pat_[\w-]{43}$/;
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const TIMEOUT_MS = 30_000;

export interface Connection {
  url: string;
  token: string;
  workspace: string | null;
  /** Lo que queda en la bitácora; sin decirlo, el CLI. `label` es el nombre del asistente. */
  client?: { name: "mcp"; label: string };
}

/** La dirección de Foco: solo su origen, y con HTTPS salvo en el propio equipo, porque el token viaja
 * en cada petición. */
export function parseUrl(raw: string): string {
  const url = URL.parse(raw.trim());
  if (url === null || !["https:", "http:"].includes(url.protocol)) {
    throw new CliError(
      EXIT.usage,
      "La dirección de Foco no vale. Escríbela entera: https://foco.ejemplo.com",
      "url_invalid",
    );
  }
  if (url.protocol === "http:" && !LOOPBACK.has(url.hostname)) {
    throw new CliError(
      EXIT.usage,
      "La dirección de Foco debe empezar por https://: sin cifrar, el token se podría leer por el camino.",
      "url_insecure",
    );
  }
  return url.origin;
}

export function parseToken(raw: string): string {
  const token = raw.trim();
  if (!TOKEN.test(token)) {
    throw new CliError(
      EXIT.unauthenticated,
      "Eso no es un token de Foco: empiezan por foco_pat_ y se copian enteros.",
      "token_malformed",
    );
  }
  return token;
}

/** Una clave como `FOC`: va en una cabecera, así que solo letras. */
export function parseKey(raw: string): string {
  const key = workspaceKey.safeParse(raw);
  if (!key.success) {
    throw new CliError(
      EXIT.usage,
      "La clave del workspace no vale: son de 2 a 5 letras, como FOC.",
      "workspace_invalid",
    );
  }
  return key.data;
}

const given = (value: string | undefined) => (value?.trim() ? value : undefined);

export async function connection(io: Io): Promise<Connection> {
  const [envUrl, envToken, envWorkspace] = [
    given(io.env["FOCO_URL"]),
    given(io.env["FOCO_TOKEN"]),
    given(io.env["FOCO_WORKSPACE"]),
  ];
  // Con todo en variables, el archivo no hace falta: que esté estropeado no estorba.
  const complete = [envUrl, envToken, envWorkspace].every((value) => value !== undefined);
  const saved = complete ? null : await loadCredentials(io);
  const chosen = envUrl ?? saved?.url;
  if (chosen === undefined) {
    throw new CliError(
      envToken === undefined ? EXIT.unauthenticated : EXIT.usage,
      envToken === undefined
        ? "No has entrado. Usa «foco auth login»."
        : "Falta la dirección de Foco: ponla en FOCO_URL.",
      envToken === undefined ? "logged_out" : "url_missing",
    );
  }
  const url = parseUrl(chosen);
  // El token guardado es de su servidor: con otra dirección no se envía.
  const own = saved !== null && saved.url === url ? saved : null;
  const token = envToken ?? own?.token;
  if (token === undefined) {
    throw new CliError(
      EXIT.unauthenticated,
      `No has entrado en ${url}. Usa «foco auth login».`,
      "logged_out",
    );
  }
  const workspace = envWorkspace ?? own?.workspace ?? null;
  return {
    url,
    token: parseToken(token),
    workspace: workspace === null ? null : parseKey(workspace),
  };
}

export function clientFor(io: Io, { url, token, workspace, client }: Connection) {
  return createTRPCClient<AppRouter>({
    links: [
      httpLink({
        url: `${url}/api/trpc`,
        // Una redirección llevaría el token a otro sitio.
        // El tipo de tRPC describe otra versión de `ReadableStream`; la respuesta es la misma.
        fetch: (input, init) => {
          const { signal, ...rest } = init as RequestInit;
          const timeout = AbortSignal.timeout(TIMEOUT_MS);
          return io.fetch(
            new Request(String(input), {
              ...rest,
              redirect: "error",
              signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
            }),
          ) as Promise<never>;
        },
        headers: {
          authorization: `Bearer ${token}`,
          "x-foco-client": client?.name ?? "cli",
          ...(client?.label ? { "x-foco-client-label": client.label } : {}),
          ...(workspace === null ? {} : { "x-foco-workspace": workspace }),
        },
      }),
    ],
  });
}
export type Client = ReturnType<typeof clientFor>;
export type Outputs = inferRouterOutputs<AppRouter>;

/** Una llamada a la API con sus errores ya traducidos. */
export async function call<T>(
  target: { io: Io; connection: Connection },
  send: (client: Client) => Promise<T>,
  context: { scope?: Scope; missing?: string } = {},
): Promise<T> {
  let answered = false;
  const io: Io = {
    ...target.io,
    async fetch(request) {
      const response = await target.io.fetch(request);
      answered = true;
      return response;
    },
  };
  try {
    return await send(clientFor(io, target.connection));
  } catch (error) {
    throw fromApi(error, { url: target.connection.url, answered, ...context });
  }
}

type Send<T> = (client: Client) => Promise<T>;

/** La sesión de un comando: sus llamadas, cada una con el scope que pide y qué decir si no existe. */
export interface Session {
  workspace: string | null;
  /** Para el WebSocket, que se autentica con un primer mensaje (TRD §8). */
  socket: { url: string; token: string };
  read<T>(send: Send<T>, missing?: string): Promise<T>;
  write<T>(send: Send<T>, missing?: string): Promise<T>;
  /** Con `alsoRead`, lo que además nombra una tarea y exige `read`. */
  focus<T>(send: Send<T>, about?: { missing?: string; alsoRead?: true }): Promise<T>;
  current(): Promise<Outputs["tokens"]["current"]>;
  /** Lo mismo en otro workspace: una clave de tarea ya dice cuál es el suyo (PRD §5.6). */
  within(key: string | null): Session;
}

const sessionOn = (io: Io, connected: Connection): Session => {
  const asking =
    (scope: Scope) =>
    <T>(send: Send<T>, missing?: string) =>
      call({ io, connection: connected }, send, {
        scope,
        ...(missing === undefined ? {} : { missing }),
      });
  /** El foco es de la cuenta: no depende de que el workspace activo siga valiendo. */
  const account = { ...connected, workspace: null };
  const current = () =>
    call({ io, connection: connected }, (api) => api.tokens.current.query(), {
      missing: `No existe el workspace ${connected.workspace ?? ""} o no tienes acceso.`,
    });
  return {
    workspace: connected.workspace,
    socket: { url: connected.url, token: connected.token },
    read: asking("read"),
    write: asking("write"),
    focus: async (send, { missing, alsoRead } = {}) => {
      try {
        return await call({ io, connection: account }, send, {
          scope: "pomodoro",
          ...(missing === undefined ? {} : { missing }),
        });
      } catch (error) {
        if (alsoRead !== true || !(error instanceof CliError)) throw error;
        if (error.reason !== "scope_missing") throw error;
        // La API no dice cuál falta: si `pomodoro` está, es el otro.
        const { scopes } = (await sessionOn(io, account).current()).token;
        throw fromReason("scope_missing", scopes.includes("pomodoro") ? "read" : "pomodoro");
      }
    },
    current,
    within: (workspace) => sessionOn(io, { ...connected, workspace }),
  };
};

export const openSession = async (io: Io, client?: Connection["client"]): Promise<Session> =>
  sessionOn(io, { ...(await connection(io)), ...(client === undefined ? {} : { client }) });
