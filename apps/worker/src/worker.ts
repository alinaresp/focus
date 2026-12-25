// Servidor de tiempo real (TRD §7–§8): WebSocket en `WS_PATH` con la cookie de sesión de Better
// Auth y `Origin` = `APP_URL`, o sin ninguno de los dos y con un token en el primer mensaje; la
// conexión LISTEN que despierta al consumidor del outbox y avisa de credenciales revocadas; el
// barrido cada 30 s (outbox, credenciales y sesiones de foco que llegaron a cero sin que ningún job
// las cerrara) por si se pierde un aviso; y `GET /health` (base alcanzable) para Coolify (TRD §13,
// D18).
import {
  createAttemptLimiter,
  type Auth,
  completeFocus,
  type createLogger,
  type Db,
  DeliveryStopped,
  drainOutbox,
  errorDiagnostics,
  forwardedIp,
  INVALID_TOKEN_RATE_LIMIT,
  type Jobs,
  type Listener,
  listen,
  liveCredentials,
  overdueFocus,
  pingDb,
  purgeExpiredCredentials,
  releaseQuarantined,
  socketSession,
  verifyToken,
} from "@foco/core";
import {
  AUTH_TIMEOUT_MS,
  CLOSE_CODES,
  MAX_CLIENT_MESSAGE_BYTES,
  MAX_SOCKETS_PER_ACCOUNT,
} from "@foco/core/realtime-protocol";
import { deliver, recheck } from "./delivery";
import { CLOSE_TRY_AGAIN, createHub, type Socket, type SocketData } from "./hub";
import { isIdle, newLimits } from "./limits";
import { CLOSE_POLICY, handleMessage, receive } from "./messages";
import { createPresence } from "./presence";

export interface WorkerOptions {
  db: Db;
  auth: Auth;
  /** APP_URL: el único `Origin` aceptado. */
  appUrl: string;
  wsPath: string;
  port: number;
  hostname?: string;
  log: ReturnType<typeof createLogger>;
  /** Para la conexión LISTEN; `null` sin ella (tests de avisos perdidos). */
  listenUrl: string | null;
  /** Barrido de outbox y credenciales; 30 s (TRD §7–§8). */
  sweepMs?: number;
  /** Cada cuánto borra las sesiones y verificaciones caducadas; 1 h (TRD §9). */
  purgeMs?: number;
  /** Sin terminar una pasada del outbox durante más de esto, `/health` da 503; 2 min (TRD §13). */
  stallMs?: number;
  /** Sockets abiertos a la vez por una cuenta; `MAX_SOCKETS_PER_ACCOUNT`. */
  maxSocketsPerAccount?: number;
  /** Plazo de un socket sin cookie para mandar `auth`; 5 s (TRD §8). */
  authTimeoutMs?: number;
  /** Encola los jobs del evento en la transacción del outbox (`Jobs.enqueueEvent`). La cola la
   * arranca y la para quien crea el worker, después de `stop()`. */
  enqueue: Jobs["enqueueEvent"];
}

export interface Worker {
  port: number;
  stop(): Promise<void>;
  /** Una pasada del consumidor del outbox (sin solaparse con otra). */
  drain(): Promise<void>;
  /** Revalida las credenciales de todos los sockets: cierra con 4001 las revocadas o caducadas. */
  sweepCredentials(): Promise<void>;
  /** Cierra con 4002 los sockets que llevan `IDLE_TIMEOUT_MS` sin `ping` (reloj simulado en los
   * tests). */
  closeIdle(nowMs?: number): void;
  /** Recomprueba todas las suscripciones abiertas. */
  recheckAll(): Promise<void>;
  /** Una pasada del barrido periódico (reloj simulado en los tests). */
  sweep(): Promise<void>;
}

/** setTimeout no admite más de 2^31−1 ms; una espera más larga se reprograma al cumplirse. */
const MAX_TIMER_MS = 2_147_483_647;

/** Lo que se guarda para un socket que no lee; pasado, se corta y al volver recarga (TRD §8). */
export const MAX_BUFFERED_BYTES = 1024 * 1024;
export const SOCKET_LIMITS = {
  maxPayloadLength: MAX_CLIENT_MESSAGE_BYTES,
  backpressureLimit: MAX_BUFFERED_BYTES,
} as const;

/** El consumidor del outbox retiene una conexión mientras `core` decide los destinatarios con otra:
 * con una sola, la entrega se atasca (fila 82 del plan de F0). */
export const MIN_POOL_SIZE = 2;

export function startWorker(options: WorkerOptions): Worker {
  const { db, log } = options;
  const poolMax = (db as { $client?: { options?: { max?: number } } }).$client?.options?.max;
  if (poolMax !== undefined && poolMax < MIN_POOL_SIZE) {
    throw new Error(
      `el pool del worker necesita al menos ${MIN_POOL_SIZE} conexiones (tiene ${poolMax})`,
    );
  }
  // Sin mensajes: un error de la base lleva los parámetros de la consulta (un token de sesión, por
  // ejemplo) y el logger no los reconoce como secretos (ESTANDARES §5).
  const diagnose = (error: unknown) => errorDiagnostics(error, { messages: false });
  const report = (what: string) => (error: unknown) => log.error({ error: diagnose(error) }, what);

  /** Comprueba la caducidad de una credencial; si la base no responde, cierra sus sockets (1011): el
   * cliente reconecta y el handshake la revalida, en vez de quedar abierto sin temporizador. */
  const expiryCheck = (credentialId: string) =>
    void checkExpiry(credentialId).catch((error: unknown) => {
      log.error({ error: diagnose(error) }, "no se pudo comprobar la caducidad de una credencial");
      for (const ws of hub.socketsOfCredential(credentialId)) {
        hub.remove(ws);
        ws.close(1011, "retry");
      }
    });
  const presence = createPresence({
    db,
    hub: () => hub,
    gateOpen: () => gateOpen(),
    epoch: () => generation,
    onError: report("presencia"),
  });
  const hub = createHub((ws) => {
    if (ws.data.credentialId !== null) expiryCheck(ws.data.credentialId);
  }, presence.changed);
  const ctx = { db, hub, gateOpen: () => gateOpen(), epoch: () => generation };

  const schedule = (ws: Socket, credentialId: string) => {
    if (ws.data.expiry !== null) clearTimeout(ws.data.expiry);
    const wait = Math.min(Math.max(ws.data.expiresAtMs - Date.now(), 0), MAX_TIMER_MS);
    ws.data.expiry = setTimeout(() => {
      ws.data.expiry = null;
      expiryCheck(credentialId);
    }, wait);
  };

  /** Pone al día la caducidad de esas credenciales con la base, o cierra las que ya no viven. */
  const refreshCredentials = async (credentialIds: readonly string[]) => {
    // Desde antes de preguntar: la latencia de la consulta no alarga nada.
    const asked = Date.now();
    const live = await liveCredentials(db, credentialIds);
    for (const credentialId of credentialIds) {
      const remainingMs = live.get(credentialId);
      if (remainingMs === undefined) {
        hub.closeCredential(credentialId);
        continue;
      }
      // Lo que le queda según la base, contado con el reloj del worker.
      const deadline = asked + remainingMs;
      for (const ws of hub.socketsOfCredential(credentialId)) {
        ws.data.expiresAtMs = deadline;
        schedule(ws, credentialId);
        // Respuestas retenidas por esa caducidad (`subscribed`, `unsubscribed`…), en su orden.
        const held = ws.data.held.splice(0);
        for (const message of held) {
          // Una lista de presencia ya es vieja, y quien la espera pudo perder el canal: se rehace.
          if (message.t === "presence") presence.changed(message.channel);
          else hub.send(ws, message);
        }
        // La sesión se había renovado sin que el worker lo supiera y se descartó algún evento: el
        // cliente recarga esos canales en vez de quedarse sin él.
        if (ws.data.missed) {
          ws.data.missed = false;
          for (const channel of ws.data.channels) hub.send(ws, { t: "resync", channel });
        }
      }
    }
  };
  const checkExpiry = (credentialId: string) => refreshCredentials([credentialId]);
  const sweepCredentials = () => refreshCredentials(hub.credentialIds());
  const recheckAll = () => recheck(ctx, hub.all());

  // Compuerta de entrega (TRD §8): se cierra al arrancar y en cuanto se pierde LISTEN, y se abre
  // cuando una puesta al día (suscripciones y credenciales) termina sin otra caída por medio: la de
  // la reconexión o, si LISTEN sigue caído, la del barrido periódico (un aviso perdido retrasa el
  // cierre como mucho 30 s). Cada entrega decide y envía dentro de una misma época abierta.
  let gate: { opened: Promise<void>; open: () => void } | null = null;
  let generation = 0;
  let stopped = false;
  const closeGate = () => {
    generation++;
    if (gate !== null) return;
    let open!: () => void;
    const opened = new Promise<void>((resolve) => (open = resolve));
    gate = { opened, open };
  };
  const openGate = () => {
    const current = gate;
    gate = null;
    current?.open();
  };
  const gateOpen = async () => {
    while (gate !== null) await gate.opened;
    // Al parar, la pasada en curso se deshace: sus eventos se entregan al volver a arrancar.
    if (stopped) throw new DeliveryStopped("worker parado");
    return generation;
  };
  closeGate();

  let running: Promise<void> | null = null;
  let again = false;
  // Cuándo se confirmó el último lote. El barrido hace una pasada cada 30 s, con un lote al menos
  // aunque no haya nada: si pasa mucho sin ninguno, la entrega está parada, sea por un error o por una
  // espera sin fin.
  const stallMs = options.stallMs ?? 120_000;
  let advancedAt = performance.now();
  let stalled = false;
  const deliveryStalled = () => {
    const now = performance.now() - advancedAt > stallMs;
    if (now && !stalled) log.error({ stallMs }, "la entrega está parada");
    stalled = now;
    return now;
  };
  const drain = (): Promise<void> => {
    if (running !== null) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        await drainOutbox(db, (event) => deliver(ctx, event), {
          onInvalid: (eventId, problem) =>
            log.error({ eventId, problem }, "evento del outbox que no valida"),
          onFailed: ({ id, type }, error, state) =>
            log.error(
              { eventId: id, type, ...state, error: diagnose(error) },
              state.quarantined ? "evento apartado del outbox" : "evento que no se pudo entregar",
            ),
          enqueue: options.enqueue,
          onBatch: () => void (advancedAt = performance.now()),
        });
      } while (again);
    })().finally(() => {
      running = null;
    });
    return running;
  };

  /** Cierra las sesiones de foco que llegaron a cero y no tienen job (TRD §11). Si a la vez corre su
   * job, solo una de las dos la cierra. */
  let closing = false;
  const closeOverdue = async () => {
    if (closing) return;
    closing = true;
    try {
      for (const timer of await overdueFocus(db, undefined)) {
        if (stopped) return;
        await completeFocus(db, timer).catch(report("cerrar una sesión de foco vencida"));
      }
    } finally {
      closing = false;
    }
  };

  /** Al arrancar, al recuperar LISTEN y en cada barrido: lo confirmado sin aviso no llegó por
   * NOTIFY. Si las comprobaciones fallan, se cierran todos los sockets y cada cliente vuelve a pasar
   * por el handshake; así la compuerta puede abrirse sin dejar a nadie sin revalidar. */
  const catchUp = async () => {
    const started = generation;
    try {
      await recheckAll();
      await sweepCredentials();
    } catch (error) {
      log.error({ error: diagnose(error) }, "puesta al día fallida: se cierran todos los sockets");
      for (const ws of hub.all()) {
        hub.remove(ws);
        ws.close(1011, "retry");
      }
    }
    // Otra caída durante las comprobaciones: la abrirá la siguiente puesta al día.
    if (started === generation) openGate();
    // A la vez: una cuenta ocupada no retrasa la entrega de los demás eventos.
    await Promise.all([drain(), closeOverdue().catch(report("sesiones de foco vencidas"))]);
  };

  /** Abre el socket con quien dice ser su handshake, o con nadie si esperará a `auth`. */
  const accept = (
    srv: Bun.Server<SocketData>,
    request: Request,
    who: Pick<SocketData, "credentialId" | "userId" | "scopes" | "expiresAtMs">,
  ): Response | undefined => {
    const upgraded = srv.upgrade(request, {
      data: {
        ...who,
        awaitingAuth: null,
        ip: forwardedIp(request.headers) ?? srv.requestIP(request)?.address ?? "desconocida",
        channels: new Set<string>(),
        viewing: new Set<string>(),
        expiry: null,
        queue: Promise.resolve(),
        missed: false,
        held: [],
        limits: newLimits(Date.now()),
      },
    });
    return upgraded ? undefined : new Response(null, { status: 400 });
  };

  /** Revalida la credencial del socket, ya registrado con ella, y le dice que puede empezar: una
   * revocación entre que se leyó y se registró no lo encontró en el hub; esta lectura sí la ve. */
  const admit = async (ws: Socket, credentialId: string) => {
    try {
      await refreshCredentials([credentialId]);
      if (hub.has(ws)) hub.send(ws, { t: "ready" });
    } catch (error) {
      log.error({ error: diagnose(error) }, "no se pudo revalidar la credencial del socket");
      hub.remove(ws);
      ws.close(1011, "error");
    }
  };

  /** Cierra el socket recién abierto si su cuenta ya tenía el máximo: los que había no se tocan. */
  const maxSockets = options.maxSocketsPerAccount ?? MAX_SOCKETS_PER_ACCOUNT;
  const tooMany = (ws: Socket) => {
    if (hub.countOf(ws.data.userId) <= maxSockets) return false;
    hub.remove(ws);
    ws.close(CLOSE_TRY_AGAIN, "sockets");
    return true;
  };

  const invalidTokens = createAttemptLimiter(INVALID_TOKEN_RATE_LIMIT);

  /** El mensaje `auth` de un socket sin cookie. Un token que no vale se cierra como uno revocado, sin
   * decir por qué. */
  const authenticate = async (ws: Socket, value: string) => {
    const { ip } = ws.data;
    // Cada conexión estrena su límite de mensajes: los intentos se cuentan por IP, antes de la base.
    const settle = await invalidTokens.take(ip);
    if (settle === null) {
      hub.remove(ws);
      ws.close(CLOSE_TRY_AGAIN, "rate");
      return;
    }
    const asked = Date.now();
    let token: Awaited<ReturnType<typeof verifyToken>> | undefined;
    try {
      token = await verifyToken(db, value);
    } finally {
      // Tampoco cuenta si lo que falló fue la base.
      await settle(token === null);
    }
    if (!hub.has(ws)) return;
    if (token === null) {
      hub.remove(ws);
      ws.close(CLOSE_CODES.credentialsRevoked, "credentials");
      return;
    }
    ws.data.credentialId = token.tokenId;
    ws.data.userId = token.userId;
    ws.data.scopes = token.scopes;
    ws.data.expiresAtMs = token.remainingMs === null ? Infinity : asked + token.remainingMs;
    hub.identify(ws);
    if (tooMany(ws)) return;
    await admit(ws, token.tokenId);
  };

  const server = Bun.serve<SocketData>({
    port: options.port,
    ...(options.hostname === undefined ? {} : { hostname: options.hostname }),
    async fetch(request, srv) {
      const url = new URL(request.url);
      const upgrade = request.headers.get("upgrade")?.toLowerCase();
      // La base y que la entrega avance. La conexión LISTEN no cuenta: se recupera sola y, mientras,
      // entrega el barrido.
      if (url.pathname === "/health" && upgrade !== "websocket") {
        if (request.method !== "GET") return new Response(null, { status: 405 });
        const up = await pingDb(db);
        const parked = deliveryStalled();
        const ok = up && !parked;
        return Response.json(
          { status: ok ? "ok" : "error", ...(parked ? { delivery: "stalled" } : {}) },
          { status: ok ? 200 : 503 },
        );
      }
      // `/`: un proxy que recorta el prefijo del dominio, como hace Coolify por defecto (TRD §13).
      if (url.pathname !== options.wsPath && url.pathname !== "/") {
        return new Response(null, { status: 404 });
      }
      if (upgrade !== "websocket") {
        return new Response(null, { status: 426, headers: { upgrade: "websocket" } });
      }
      const origin = request.headers.get("origin");
      if ((request.headers.get("cookie") ?? "") === "") {
        // Un navegador siempre manda `Origin`, y lo suyo es la cookie. Sin él, el CLI: dirá quién es
        // en su primer mensaje.
        if (origin !== null) {
          return new Response(null, { status: origin === options.appUrl ? 401 : 403 });
        }
        return accept(srv, request, {
          credentialId: null,
          userId: "",
          scopes: [],
          expiresAtMs: Infinity,
        });
      }
      if (origin !== options.appUrl) return new Response(null, { status: 403 });
      let found;
      try {
        found = await socketSession(options.auth, request.headers);
      } catch (error) {
        log.error({ error: diagnose(error) }, "no se pudo leer la sesión del socket");
        return new Response(null, { status: 503 });
      }
      if (found === null) return new Response(null, { status: 401 });
      const { sessionId, userId, expiresAtMs } = found;
      return accept(srv, request, { credentialId: sessionId, userId, scopes: null, expiresAtMs });
    },
    websocket: {
      data: {} as SocketData,
      ...SOCKET_LIMITS,
      open(ws) {
        hub.add(ws);
        if (ws.data.credentialId === null) {
          const wait = options.authTimeoutMs ?? AUTH_TIMEOUT_MS;
          const timer = setTimeout(() => {
            hub.remove(ws);
            ws.close(CLOSE_POLICY, "auth");
          }, wait);
          ws.data.awaitingAuth = { timer, untilMs: Date.now() + wait };
          return;
        }
        if (tooMany(ws)) return;
        // Los mensajes del cliente esperan a que termine: van en la misma cola.
        ws.data.queue = admit(ws, ws.data.credentialId);
      },
      message(ws, raw) {
        const message = receive(hub, ws, raw);
        if (message === null) return;
        ws.data.queue = ws.data.queue
          .then(() => {
            if (!hub.has(ws)) return undefined;
            if (message.t === "auth") return authenticate(ws, message.token);
            return handleMessage(ctx, ws, message);
          })
          .catch((error: unknown) => {
            log.error({ error: diagnose(error) }, "mensaje del socket");
            ws.close(1011, "error");
          });
      },
      close(ws) {
        hub.remove(ws);
      },
    },
  });

  const listener: Listener | null =
    options.listenUrl === null
      ? null
      : listen(options.listenUrl, {
          onConnected: () => {
            // Cerrada otra vez aunque un barrido la reabriera durante la caída: solo esta puesta al
            // día cubre lo revocado hasta ahora.
            closeGate();
            void catchUp().catch(report("puesta al día tras LISTEN"));
          },
          onNotification: (channel, payload) => {
            if (channel === "foco_events") void drain().catch(report("consumidor del outbox"));
            else hub.closeCredential(payload);
          },
          onError: (error) => {
            closeGate();
            log.warn({ error: diagnose(error) }, "conexión LISTEN perdida; reintentando");
          },
        });
  // Lo apartado se vuelve a probar una vez por arranque: una versión nueva quizá ya sabe entregarlo.
  // Si la base no contesta entonces, en el siguiente barrido.
  let released = false;
  const retryQuarantined = async () => {
    if (released) return;
    try {
      const count = await releaseQuarantined(db);
      released = true;
      if (count > 0) log.warn({ count }, "eventos apartados que se vuelven a probar");
    } catch (error) {
      report("recuperar los eventos apartados")(error);
    }
  };
  void retryQuarantined();
  if (listener === null) void catchUp().catch(report("puesta al día al arrancar"));

  // El barrido es una puesta al día completa: primero suscripciones y credenciales, después el
  // outbox. Así también entrega (y reabre la compuerta) aunque LISTEN siga caído.
  const sweep = setInterval(() => {
    void retryQuarantined();
    void catchUp().catch(report("barrido periódico"));
  }, options.sweepMs ?? 30_000);
  let purging: Promise<unknown> | null = null;
  const purge = () => {
    purging ??= purgeExpiredCredentials(db)
      .catch(report("borrado de credenciales caducadas"))
      .finally(() => {
        purging = null;
      });
  };
  purge();
  const purgeTimer = setInterval(purge, options.purgeMs ?? 3_600_000);
  const closeIdle = (nowMs = Date.now()) => {
    for (const ws of hub.all()) {
      if (!isIdle(ws.data.limits, nowMs)) continue;
      hub.remove(ws);
      ws.close(CLOSE_CODES.idle, "idle");
    }
  };
  const idle = setInterval(() => closeIdle(), 1_000);

  return {
    port: server.port ?? options.port,
    drain,
    sweepCredentials,
    closeIdle,
    recheckAll,
    sweep: catchUp,
    async stop() {
      stopped = true;
      presence.stop();
      clearInterval(sweep);
      clearInterval(idle);
      clearInterval(purgeTimer);
      openGate();
      await listener?.stop();
      for (const ws of hub.all()) {
        hub.remove(ws);
        ws.close(1001, "shutdown");
      }
      await server.stop(true);
      await running?.catch(() => undefined);
      await purging;
    },
  };
}

export { CLOSE_CODES };
