---
scope: fase-2
tipo: plan-de-implementacion
prd: docs/PRD.md
---



# Plan F2 — Foco, CLI y MCP

**Fase:** F2 · **Hitos:** 4 · **Estado:** en curso · **Última actualización:** 2026-12-24

**Fuente normativa:** [PRD](../PRD.md) [§4](../PRD.md#4-fases-de-entrega) (fila F2), [§5.7](../PRD.md#57-tokens-personales), [§6.5](../PRD.md#65-tokens-personales), [§8.1](../PRD.md#81-contenido) (tiempo dedicado), [§10](../PRD.md#10-foco), [§14](../PRD.md#14-cli-y-mcp), [§16](../PRD.md#16-clientes-y-paridad) y [§19.1](../PRD.md#191-criterios-de-éxito) (C2, C3 y C6).

**Documentos vinculantes:** [AGENTS](../../AGENTS.md) · [TRD](../TRD.md) [§5](../TRD.md#5-modelo-de-datos), [§8](../TRD.md#8-tiempo-real), [§9](../TRD.md#9-autenticación-por-cliente), [§10](../TRD.md#10-cli-y-mcp), [§11](../TRD.md#11-foco) y [§16](../TRD.md#16-hipótesis-por-verificar) · [ESTANDARES](../ESTANDARES.md) · [FLUJO](../FLUJO.md) [§12](../FLUJO.md#12-foco-en-la-web), [§13](../FLUJO.md#13-token-personal), [§14](../FLUJO.md#14-terminal-historia-h2) y [§15](../FLUJO.md#15-claude-opera-el-tablero-historia-h3) · [DESIGN-SYSTEM](../DESIGN-SYSTEM.md) · [TESTING-ADVERSARIAL](../TESTING-ADVERSARIAL.md) [§4.5](../TESTING-ADVERSARIAL.md#45-contenido-hostil), [§4.6](../TESTING-ADVERSARIAL.md#46-tokens-cli-y-mcp), [§4.7](../TESTING-ADVERSARIAL.md#47-tiempo-real), [§4.8](../TESTING-ADVERSARIAL.md#48-foco) y [§5](../TESTING-ADVERSARIAL.md#5-criterio-de-salida-por-fase).

> Plan de ejecución, no fuente normativa. Si contradice el PRD, gana el PRD; en lo técnico, el TRD. Ciclo de cada tarea y reglas: [README del plan](./README.md).

---

## §0. Cómo se usa

- No se empieza F2 sin F1 cerrada: su casilla marcada en [PRD §22](../PRD.md#22-checklist-de-salida) y `develop` fusionada a `main`.
- Los hitos van en orden: el foco (hito 1) y los tokens (hito 2) son la base del binario (hito 3), y el servidor MCP (hito 4) reutiliza la credencial y el cliente del binario.
- Cada hito se trabaja en `fase-2/hito-M`, creada desde `develop`; al cerrarlo se fusiona a `develop` y la rama se borra.
- La cabecera de «Commit» de cada tarea es la propuesta; el cuerpo y los pies se escriben al commitear con lo que de verdad se hizo.
- Si algo no puede hacerse como dicen el PRD, el TRD o este plan, se anota en §9 antes de implementarlo distinto.

---

## §1. Prerrequisitos

- [ ] F1 cerrada: casilla F1 de [PRD §22](../PRD.md#22-checklist-de-salida) marcada y todos los tests de F0 y F1 en verde.
- [ ] `develop` al día con `main` y rama `fase-2/hito-1` creada desde `develop`.
- [ ] Contenedor `dev` levantado ([README](../../README.md#desarrollo-local)) y Codex CLI con sesión en el equipo del autor.
- [x] H9 sigue abierta en [TRD §16](../TRD.md#16-hipótesis-por-verificar): el diseño de F2-T03 no se apoya en ella hasta verificarla.

---

## §2. Decisiones ya cerradas que el plan aplica

| Decisión | Referencia |
|---|---|
| Tokens personales de toda la cuenta, con hash, scopes y workspace activo por petición. | [DP-05](../PRD.md#23-decisiones-de-producto), [D10](../TRD.md#15-decisiones) |
| La administración (personas, accesos, tokens, automatizaciones, purga) solo desde la web: ninguna tool ni comando la hace. | [DP-16](../PRD.md#23-decisiones-de-producto) |
| Un token con `write` crea estructura como un member, pero nunca archiva ni borra; los proyectos no se borran. | [DP-02](../PRD.md#23-decisiones-de-producto), [DP-17](../PRD.md#23-decisiones-de-producto), [D27](../TRD.md#15-decisiones) |
| La clave pública (`FOC-42`) identifica la tarea en CLI y MCP. | [DP-09](../PRD.md#23-decisiones-de-producto), [D11](../TRD.md#15-decisiones) |
| Fechas sin zona y "hoy" en la zona horaria de la cuenta: estadísticas por día y `--due` del CLI. | [DP-03](../PRD.md#23-decisiones-de-producto), [D25](../TRD.md#15-decisiones) |
| Mensajes del CLI y descripciones de tools en español; nombres en inglés. | [DP-15](../PRD.md#23-decisiones-de-producto), [D14](../TRD.md#15-decisiones) |
| Solo Postgres: pg-boss como cola del autocompletado de foco. | [D1](../TRD.md#15-decisiones) |
| Bun en el worker y el CLI; binario AOT por sistema operativo. | [D3](../TRD.md#15-decisiones) |
| tRPC como única API, también para CLI y MCP. | [D7](../TRD.md#15-decisiones) |
| Cada mutación de foco y de tokens emite su evento por el outbox. | [D8](../TRD.md#15-decisiones) |
| `Temporal` nativo para el cálculo de tiempos. | [D15](../TRD.md#15-decisiones) |
| Tests del worker contra Postgres real con una base efímera por archivo. | [D17](../TRD.md#15-decisiones), [D29](../TRD.md#15-decisiones) |
| Límite de tasa en memoria por token, por IP para tokens inválidos y por socket. | [D19](../TRD.md#15-decisiones) |
| Nombres de tools MCP sin prefijo. | [D28](../TRD.md#15-decisiones) |

---

## §3. Hitos

| Hito | Tareas | Rama |
|---|---|---|
| 1 · Foco | T01–T05 | `fase-2/hito-1` |
| 2 · Tokens y API para clientes | T06–T09 | `fase-2/hito-2` |
| 3 · Binario `foco` | T10–T14 (con T12b) | `fase-2/hito-3` |
| 4 · Servidor MCP y cierre | T15–T19 | `fase-2/hito-4` |

### Hito 1 · Foco

**Objetivo:** sesiones de foco y descansos completos en el núcleo, el worker y la web, con el tiempo del servidor como única fuente.

#### F2-T01 · Esquema de foco
- [x] Hecha
- **Hace:** `pomodoro_settings`, `pomodoro_sessions` (con `CHECK` de descanso sin tarea e índice de una sesión activa) y `pomodoro_pauses` ([TRD §5](../TRD.md#5-modelo-de-datos)). Las pausas de una sesión no pueden solaparse.
- **Tests primero:** `pomodoro.break-never-linked-to-task`, `adv.pomodoro.tampered-pause-rows`.
- **Commit:** `feat(db): 🗃️ esquema de ajustes, sesiones y pausas de foco`

#### F2-T02 · Ciclo de vida de una sesión
- [x] Hecha
- **Hace:** iniciar (foco o descanso, con o sin tarea), pausar, reanudar, detener (cuenta los minutos reales) y descartar; tiempo calculado con marcas del servidor y `serverNow` en cada respuesta ([TRD §11](../TRD.md#11-foco)). Descartar no suma tiempo dedicado.
- **Tests primero:** `adv.pomodoro.concurrent-start`, `adv.pomodoro.negative-duration`, `adv.pomodoro.pause-without-session`, `adv.pomodoro.task-without-access`, `pomodoro.stop-counts-discard-does-not`.
- **Commit:** `feat(core): 👔 ciclo de vida de sesiones de foco y descansos`

#### F2-T03 · Autocompletado y ciclo automático
- [x] Hecha
- **Hace:** job `pomodoro.complete` en pg-boss reprogramado al pausar y reanudar (verifica H9 y anota el resultado en el TRD), inicio automático de descanso y de foco según ajustes. Un job por tramo: reanudar crea otro y el anterior, de otra generación, ya no hace nada.
- **Tests primero:** `pomodoro.autocomplete.survives-pause-resume`.
- **Commit:** `feat(worker): 🧵 autocompletar sesiones de foco con jobs reprogramables`

#### F2-T04 · Ajustes, estadísticas, CSV y tiempo dedicado
- [x] Hecha
- **Hace:** ajustes con límites, estadísticas de la cuenta en todos sus workspaces (días en la zona de la cuenta), tareas sin acceso ocultas, CSV con fórmulas neutralizadas y tiempo dedicado por tarea. Una tarea sin acceso aparece como "Tarea sin acceso" y sus minutos se conservan.
- **Tests primero:** `adv.pomodoro.settings-tampering`, `adv.token.stats-other-user`, `adv.pomodoro.stats-hide-lost-access`, `adv.csv.formula-injection`.
- **Commit:** `feat(core): ✨ ajustes, estadísticas, CSV y tiempo dedicado de foco`

#### F2-T05 · Foco en la web
- [x] Hecha
- **Hace:** `/foco`, widget en la barra lateral, chip "En foco" en la tarjeta, sonido y notificación del navegador, `/foco/estadisticas` con chart.js y `/ajustes/foco` ([FLUJO §12](../FLUJO.md#12-foco-en-la-web)); sesión compartida en vivo por el canal `user:`. El contador solo muestra el tiempo del servidor corregido por desfase; botón Detener, opción Descartar, propuesta de descanso al terminar y exportación CSV desde las estadísticas. Grupo "Foco de hoy" al final de `/me` ([FLUJO §6](../FLUJO.md#6-mis-tareas), [PRD §7](../PRD.md#7-proyectos-carpetas-y-tableros)), oculto si está vacío.
- **Tests primero:** `adv.pomodoro.clock-skew-client`, `pomodoro.drift-under-1s`.
- **Commit:** `feat(web): ✨ pantalla de foco, widget, estadísticas y ajustes`

**Listo cuando:** T01–T05 marcadas; los tests de foco de [TESTING-ADVERSARIAL §4.8](../TESTING-ADVERSARIAL.md#48-foco) en verde, incluido `pomodoro.drift-under-1s` (C6); H9 anotada como resuelta en [TRD §16](../TRD.md#16-hipótesis-por-verificar).

---

### Hito 2 · Tokens y API para clientes

**Objetivo:** un token personal actúa por tRPC y por WebSocket sin poder nunca más que su cuenta ni administrar nada.

#### F2-T06 · Tokens personales en el núcleo
- [x] Hecha
- **Hace:** tabla `api_tokens`, crear (valor `foco_pat_` mostrado una vez), revocar y verificar por hash con comparación en tiempo constante; `last_used_at`. El valor tiene 32 bytes y se guarda su SHA-256; los tokens revocados o caducados nunca autentican.
- **Tests primero:** `adv.token.timing-safe`, `adv.token.revoked-reuse`, `adv.token.expired-reuse`, `adv.token.malformed-header`.
- **Commit:** `feat(core): 🛂 tokens personales con hash, caducidad y revocación`

#### F2-T07 · Actor de token en la API
- [x] Hecha
- **Hace:** contexto tRPC con `Authorization`, `X-Foco-Workspace`, `X-Foco-Client` y `X-Foco-Client-Label` ([TRD §9](../TRD.md#9-autenticación-por-cliente)); filtro por scopes; límites por token e IP. `X-Foco-Client` solo admite `cli` o `mcp` (otro valor responde 400); los scopes se comprueban antes que la membresía; ningún token administra, archiva ni purga; el límite por IP es para tokens inválidos.
- **Tests primero:** `adv.token.bruteforce-ratelimit`, `adv.token.pomodoro-scope-task-mutation`, `adv.token.admin-via-token`, `adv.token.cross-workspace`, `idor.workspace-header-not-member`, `adv.token.actor-client-spoof`, `adv.token.pomodoro-start-with-task-needs-read`, `can.property-token-never-exceeds-session`, `can.token-cannot-archive-or-delete`.
- **Commit:** `feat(api): 🛂 autenticación por token con scopes y workspace por cabecera`

#### F2-T09 · WebSocket con token
- [x] Hecha
- **Orden:** va antes que F2-T08, que prueba que revocar un token cierra su socket.
- **Hace:** mensaje `auth` como primer mensaje para sockets sin cookie, con plazo de 5 s; canal `user:` con scope `read` o `pomodoro`. Los eventos de foco van sin su tarea a un token sin `read` (la redacción por acceso ya está desde F2-T04; aquí se le añaden los scopes del socket).
- **Tests primero:** `ws.token-auth-first-message`, `ws.user-channel-not-spoofable` (con token), `ws.token-pomodoro-scope-no-notifications`.
- **Commit:** `feat(worker): 🛂 autenticar sockets del CLI con token`

#### F2-T08 · Tokens en la web
- [x] Hecha
- **Hace:** `/ajustes/tokens` con alta (nombre, scopes, caducidad), valor visible una vez y revocación que cierra sus sockets ([FLUJO §13](../FLUJO.md#13-token-personal)). El valor se muestra con botón de copiar.
- **Tests primero:** `adv.token.revoked-reuse` (E2E con socket abierto), `logs.redact-secrets` (creación de token).
- **Commit:** `feat(web): ✨ crear y revocar tokens personales desde ajustes`

**Listo cuando:** T06–T09 marcadas; los tests de tokens y sockets de las tareas del hito en verde; un token revocado desde `/ajustes/tokens` deja de autenticar y pierde al instante sus sockets abiertos.

---

### Hito 3 · Binario `foco`

**Objetivo:** el binario `foco` opera tareas, checklists y foco desde la terminal, y la CI lo compila para Linux, macOS y Windows.

#### F2-T10 · Esqueleto del CLI, sesión y configuración
- [x] Hecha
- **Hace:** `packages/cli` con commander, `auth login|logout|whoami`, `workspace list|use`, archivo de credenciales 0600 con `env-paths`, variables `FOCO_*`, `--json` por defecto fuera de terminal y códigos de salida de [TRD §10](../TRD.md#10-cli-y-mcp). El token nunca aparece en ninguna salida.
- **Tests primero:** `adv.cli.config-world-readable`, `adv.cli.token-never-in-output`, `adv.cli.args-injection`.
- **Commit:** `feat(cli): ✨ binario foco con login, workspaces y códigos de salida`

#### F2-T11 · Comandos de proyectos, tableros y tareas
- [x] Hecha
- **Hace:** `project`, `folder`, `board list|show`, `task list|show|create|update|move|transfer|assign|unassign|done|tag|trash|restore` con clave o UUID; textos de terceros sin secuencias de control.
- **Tests primero:** `adv.token.read-scope-writes-cli`, `adv.cli.terminal-escapes`.
- **Commit:** `feat(cli): ✨ comandos de proyectos, tableros y tareas por clave`

#### F2-T12 · Checklists y foco en el CLI
- [x] Hecha
- **Hace:** `checklist`, `pomodoro start|pause|resume|stop [--discard]|status|stats|settings`; `--wait` con cuenta atrás en Ink, campana y notificación del sistema con el módulo propio (`notify-send`, `osascript`, PowerShell). El aviso no empaqueta binarios externos.
- **Tests primero:** `adv.pomodoro.concurrent-start` (web y CLI a la vez), `adv.token.pomodoro-start-with-task-needs-read` (salida 4).
- **Commit:** `feat(cli): ✨ gestionar checklists y sesiones de foco con aviso`

#### F2-T12b · Orquestar el ciclo de una tarea
- [x] Hecha
- **Hace:** workflow `/foco-hito` de Claude Code con los agentes `Explore` (Haiku) y `coder` (Sonnet), y `scripts/task.sh` como puerta de comprobaciones, revisión, commit y PR; skill `/orquestar`, vigilador de agentes y cerebro de lecciones ([README del plan](./README.md#con-el-workflow), TRD D82). Push y PR solo con el permiso del autor, dado en su terminal.
- **Tests primero:** `repo.task-gate`, `repo.agent-guard`.
- **Commit:** `chore(repo): 🧑‍💻 orquestar las tareas del plan con dos agentes`

#### F2-T13 · Tablero en vivo en la terminal
- [x] Hecha
- **Hace:** `foco board watch` con Ink sobre el WebSocket autenticado por token, reconexión y salida con `q`. Las columnas se redibujan con cada evento y la reconexión se pone al día.
- **Tests primero:** `ws.token-auth-first-message` (desde el binario), `adv.cli.terminal-escapes` (eventos en vivo).
- **Commit:** `feat(cli): ✨ foco board watch con el tablero en vivo`

#### F2-T13b · Cerrar los huecos de la puerta y del vigilador
- [x] Hecha
- **Hace:** las filas 8 a 11 y 14 de §4: `jq` en la imagen `dev`, el vigilador solo protege su propio repo, `check` encuentra los tests con tildes, un import nuevo en un test pasa por otro agente y no se sube nada si la carpeta cambia durante `pre-push`. El vigilador deja de bloquear lecturas y llamadas normales a la puerta, vistas al hacer F2-T13. El test de `board watch` sin conexión deja de fallar según el momento (7 de 45 al variar cuándo llega el evento). La hace la sesión principal: los agentes no cambian su puerta.
- **Tests primero:** `repo.task-gate`, `repo.agent-guard`.
- **Commit:** `fix(repo): 🐛 cerrar los huecos de la puerta y del vigilador`

#### F2-T14 · Binarios AOT por sistema operativo
- [x] Hecha
- **Hace:** `bun run cli:build` y job de CI en matriz Linux, macOS y Windows con `bun build --compile --aot` (S1), adjuntando los binarios a cada release. Un job por sistema operativo, porque el AOT no compila para otro.
- **Tests primero:** `adv.cli.token-never-in-output` (contra cada binario compilado), `repo.no-secrets-in-history` (artefactos).
- **Sin comprobar:** los runners de macOS y Windows y el adjuntado a una release no se pueden probar en local; se ven en la primera subida, que hace el autor. En local solo se ha compilado y probado el binario de Linux.
- **Commit:** `ci(cli): 👷 compilar foco con AOT en Linux, macOS y Windows`

#### F2-T14b · Arreglar la CI y la imagen web tras la primera subida
- [x] Hecha
- **Hace:** lo que descubrió la primera CI en GitHub: `scripts/ci.sh` no arranca con el `tr` de GNU y la imagen web de producción no se construye, porque `next build` comprueba los tipos de los E2E y uno importa `scripts/`, que no se copia. El test de los mensajes de commit ya no rechaza la fusión que GitHub crea para probar cada PR. En `/foco-hito`: una decisión técnica no detiene la tarea, un campo con `""` cuenta como vacío y `nota` lleva una indicación de quien lo lanza. La hace la sesión principal.
- **Tests primero:** `repo.task-gate` (`scripts/foco-hito.test.ts`), `scripts/ci.test.ts`, `infra.images-non-root` (`scripts/check-images.sh` en un clon limpio).
- **Commit:** `ci(ci): 💚 arrancar en los runners y construir la imagen web`

#### F2-T14s · El binario de Windows en su runner
- [x] Hecha
- **Hace:** lo que descubrió el primer PR en GitHub: el runner de Windows no trae `unzip`, así que gitleaks se extrae con 7-Zip, que sí trae; y un `.gitattributes` deja LF en todos los sistemas, porque Git en Windows pone CRLF y bash no entiende así `check-secrets.sh`. La hace la sesión principal.
- **Tests primero:** `scripts/binaries-workflow.test.ts`.
- **Commit:** `ci(ci): 💚 analizar el binario de Windows en su runner`

**Listo cuando:** T10–T14 marcadas; los tests de las tareas del hito en verde, también contra los binarios compilados; la CI produce el binario de Linux, macOS y Windows.

---

### Hito 4 · Servidor MCP y cierre

**Objetivo:** corregir lo que encontró la revisión del proyecto del 2026-12-24 (T14c–T14r); después, Claude opera el tablero con `foco mcp` y la fase se cierra con C2, C3 y C6 verificados.

#### F2-T14c · Documentos al día, licencia y correcciones en el plan
- [x] Hecha
- **Hace:** lo que dejó la revisión de todo el proyecto del 2026-12-24. Corrige los documentos que decían algo falso (estado del TRD, el PRD, el README y los planes de F0 y F1; árbol del repo; build; salud; Sentry), publica la licencia MIT (DP-23), registra las decisiones DP-20 a DP-23 y reparte el resto en F2-T14d a F2-T14m. Retira `SENTRY_DSN`, que se validaba y no hacía nada (TRD D85).
- **Tests primero:** `repo.docs-links` (`scripts/docs.test.ts`): ningún enlace interno roto y toda variable de `env.ts` está en el README, y al revés.
- **Commit:** `docs(docs): 📝 poner los documentos al día y fijar la licencia MIT`

#### F2-T14d · Invitaciones que no devuelven el acceso
- [x] Hecha
- **Hace:** quitar a alguien, o que deje de ser admin, cancela también las invitaciones pendientes que envió; la vista previa pública de una invitación tiene límite por IP; invitar y reenviar tienen un límite propio por cuenta, porque cada uno envía un email; un token solo crea tableros y carpetas en el workspace de su cabecera.
- **Tests primero:** `adv.invite.removed-inviter-comes-back`, `adv.invite.preview-rate-limit`, `adv.invite.email-flood`, `adv.token.structure-other-workspace`.
- **Commit:** `fix(core): 🔒️ cancelar las invitaciones de quien pierde el acceso`

#### F2-T14e · Credenciales y sesiones
- [x] Hecha
- **Hace:** restablecer la contraseña revoca los tokens personales y cierra sus sockets (DP-21); las filas 65 y 79 de [fase-0 §4](./fase-0.md#4-hallazgos-conocidos): `superseded` solo si la contraseña cambió de verdad, y activar un workspace mientras se borra no acaba en deadlock; se decide la fila 83; las sesiones caducadas y las verificaciones vencidas se borran solas.
- **Tests primero:** `auth.password-reset-revokes-tokens`, `auth.reset-superseded-only-if-changed`, `race.activate-vs-delete-workspace`, `ops.expired-credentials-purged`.
- **Commit:** `fix(core): 🔒️ revocar los tokens al restablecer la contraseña`

#### F2-T14f · Foco privado
- [x] Hecha
- **Hace:** los eventos `pomodoro.*` salen solo por `user:` de su dueño (DP-20); quien mira la tarea se entera de que cambió su tiempo dedicado sin saber de quién; no se inicia foco en una tarea de un proyecto archivado. TRD §7, §8 y §11 dicen lo mismo.
- **Tests primero:** `ws.focus-private-to-owner`, `adv.pomodoro.archived-project`.
- **Commit:** `fix(core): 🔒️ no revelar quién está en foco en una tarea`

#### F2-T14g · Outbox, jobs y salud que no se atascan
- [x] Hecha
- **Hace:** un evento que falla siempre se aparta tras varios intentos en vez de bloquear los siguientes; los jobs fallidos quedan en el log y reintentan con espera; las conexiones largas detectan un corte de red silencioso; un socket que no lee no acumula memoria sin límite y hay un tope de sockets por cuenta; `/health` del worker dice cuándo la entrega está parada.
- **Tests primero:** `outbox.poison-event-quarantined`, `jobs.failure-logged`, `ops.delivery-stall-detected`, `ws.slow-reader-closed`, `ws.sockets-per-account`, `db.silent-connection-cut`.
- **Commit:** `fix(worker): 🐛 detectar y apartar lo que detiene la entrega`

#### F2-T14h · Tableros grandes y ediciones a la vez
- [x] Hecha
- **Hace:** un tablero con más de 1.000 tareas reparte el tope por columna y dice cuándo falta algo; borrar una columna mueve sus tareas en bloque, no una a una; dos personas que editan campos distintos de una tarea no se pisan, y quien reescribe una descripción que otra persona cambió entretanto lo sabe antes de reemplazarla; se retiran las columnas de la base que nadie escribe.
- **Tests primero:** `task.list-large-board`, `race.edit-different-fields`, `race.edit-same-description`, tests de comportamiento de `columns.delete`.
- **Commit:** `fix(core): 🐛 no perder columnas ni ediciones en tableros grandes`

#### F2-T14i · Terminal completa
- [x] Hecha
- **Hace:** DP-22 en el CLI: renombrar y borrar checklists e ítems, y crear carpetas y tableros; ver la papelera; `task list` dice cuándo está cortada también con `--json`; `board watch` se ajusta al alto; `| head` no acaba en error. TRD §10 lista lo mismo que el binario.
- **Tests primero:** `cli.commands-table` (los comandos del binario coinciden con TRD §10), `adv.cli.closed-pipe`.
- **Commit:** `feat(cli): ✨ checklists completas y crear carpetas y tableros`

#### F2-T14j · Cuenta y salidas en la web
- [x] Hecha
- **Hace:** `/ajustes/cuenta` ([FLUJO §1](../FLUJO.md#1-registro-y-verificación)) con nombre, handle, zona horaria, contraseña y sesiones abiertas; «Cerrar sesión» en el menú de la cuenta; «Nuevo workspace» en el selector; salida de «Compartido conmigo»; filas 78, 80 y 81 de [fase-0 §4](./fase-0.md#4-hallazgos-conocidos).
- **Tests primero:** `web.sign-out-everywhere`, `web.account-settings` (E2E y axe), `web.switch-workspace-order`, `auth.stale-read-keeps-session-cookie`, `web.controls-wait-for-hydration`, `web.links-spend-no-quota`.
- **Commit:** `feat(web): ✨ ajustes de cuenta y cerrar sesión desde el menú`

#### F2-T14k · Errores, cargas y cabeceras de seguridad
- [x] Hecha
- **Hace:** páginas propias de error y de «no existe», en español y con salida; «Cargando…» cuando una navegación tarda; cabeceras de seguridad en todas las respuestas de la web (CSP con nonce, sin marcos ajenos, `nosniff`, `Referrer-Policy`, HSTS en producción).
- **Tests primero:** `web.security-headers`, `web.error-pages` (E2E y axe).
- **Commit:** `feat(web): 🥅 páginas de error propias y cabeceras de seguridad`

#### F2-T14l · Organizar tableros y tags en la web
- [x] Hecha
- **Hace:** mover un tablero de carpeta y renombrar tags desde la web; «Crear proyecto» en `/me` cuando no hay ninguno; el foco del teclado vuelve a su sitio al cerrar cada confirmación; se retiran los textos que nadie usa.
- **Tests primero:** `a11y.focus-returns`, `web.messages-used`, tests de comportamiento y E2E de mover y renombrar.
- **Commit:** `feat(web): 🚸 mover tableros de carpeta y renombrar tags`

#### F2-T14m · Operación y dependencias
- [x] Hecha
- **Hace:** el worker acepta el WebSocket con y sin el prefijo `/ws`, porque Coolify lo recorta por defecto; Dependabot y `bun audit` en la CI; trazas de Playwright al fallar; imágenes base fijadas por digest; filas 11, 12, 53 y 56 de [fase-0 §4](./fase-0.md#4-hallazgos-conocidos). El README dice qué hace de verdad Coolify con un contenedor enfermo, cómo llevar las copias fuera del servidor y cómo pasa `develop` a `main` con las ramas protegidas.
- **Tests primero:** `infra.ws-prefix-stripped`, `repo.dependency-audit`, `scripts/check-commit-msg.test.ts`, `scripts/check-secrets.test.sh`.
- **Commit:** `ci(infra): 👷 preparar el despliegue y vigilar las dependencias`

#### F2-T14n · Foco y proyectos que se archivan
- [x] Hecha
- **Hace:** las filas 33 y 34 de §4: empezar un foco bloquea también el proyecto de destino si la tarea se transfirió entretanto, en el orden de siempre; y quien solo tiene la tarea se entera de que su proyecto se archiva o se desarchiva, sin saber cuál es.
- **Tests primero:** `adv.pomodoro.archived-project` con la transferencia y el archivado a la vez; `ws.archived-reaches-task`.
- **Commit:** `fix(core): 🐛 no iniciar foco en un proyecto que se archiva`

#### F2-T14o · Fallos de toda la cola y tope exacto de los sockets
- [x] Hecha
- **Hace:** las filas 36, 37 y 68 a 70 de §4: si falla la cola entera, ningún evento gasta sus intentos ni se aparta, y `/health` lo enseña; el socket que cruza el tope de memoria pendiente se corta en ese envío, no en el siguiente; y al reconectar al canal de una tarea no llega lo que le pasó a su proyecto antes de que ella llegara.
- **Tests primero:** `outbox.shared-failure-not-quarantined`; `ws.slow-reader-closed` con un último mensaje que cruza el tope; `ws.archived-reaches-task` con una tarea transferida después.
- **Commit:** `fix(worker): 🐛 no apartar eventos si falla la cola entera`

#### F2-T14p · Teclado en tableros grandes
- [x] Hecha
- **Hace:** las filas 39 a 41 de §4: en un tablero con tareas sin enseñar, mover una fuera de lo visible deja el foco en su columna de destino, y Alt+↓ pasa también por delante de las que no se enseñan; el E2E de dos personas no depende de qué lectura llega antes.
- **Tests primero:** E2E con un tablero recortado: «Mover a» y Alt+↓ en el borde; caso de `tasks.move` con la siguiente sin enseñar.
- **Commit:** `fix(web): ♿️ mover con teclado más allá de lo que se enseña`

#### F2-T14q · Últimos detalles de la cuenta y las cabeceras
- [x] Hecha
- **Hace:** las filas 47 a 58 de §4: el último workspace que se abre es siempre el activo; las páginas de la cuenta enseñan el activo aunque allí se sea guest; guardar los datos no pisa lo que se escribe entretanto; sin workspace también se puede volver a entrar sin salir de la página; y la política de contenido llega a toda página y sobrevive a un refresco.
- **Tests primero:** casos nuevos de `web.switch-workspace-order`, `web.account-settings`, `web.controls-wait-for-hydration`, `web.security-headers` y `web.error-pages`.
- **Commit:** `fix(web): 🐛 respetar el último workspace y lo que se escribe`

#### F2-T14r · Últimos detalles de organizar
- [x] Hecha
- **Hace:** las filas 59 a 63 y 73 a 76 de §4: crear el primer proyecto lleva siempre a su página; ni el foco ni lo escrito se pierden al renombrar un tag o mover un tablero, tampoco con una red lenta; mover una tarjeta con una relectura que falla tampoco lo pierde; bajar una tarjeta un sitio pide poder leer su tablero; repetir un cambio de workspace no pisa el de otra pestaña; y cada texto del catálogo se busca con el traductor que lo pide.
- **Tests primero:** casos nuevos de `a11y.focus-returns`, `task.list-large-board`, `web.switch-workspace-order`, `web.security-headers` y `web.messages-used`, E2E con la respuesta retenida, y `tasks/move.test.ts` con un guest de una sola tarea.
- **Commit:** `fix(web): ♿️ no perder el foco ni lo escrito al organizar`

#### F2-T15 · Servidor MCP y tools de lectura
- [x] Hecha
- **Hace:** `foco mcp` por stdio con `McpServer`, reutilizando la credencial del CLI; tools de lectura de [TRD §10](../TRD.md#10-cli-y-mcp) con contenido de personas delimitado; logs a stderr. Envía `X-Foco-Client: mcp` con su etiqueta; los delimitadores que aparezcan en el texto se escapan; stdout solo lleva JSON-RPC.
- **Tests primero:** `adv.mcp.prompt-injection-title`, `adv.mcp.prompt-injection-description`, `adv.mcp.unknown-tool`, `adv.mcp.invalid-json-stdio`, `adv.mcp.oversized-input`, `mcp.logs-to-stderr`.
- **Commit:** `feat(mcp): ✨ servidor MCP por stdio con tools de lectura`

#### F2-T16 · Tools de escritura y de foco
- [x] Hecha
- **Hace:** tools de escritura y de foco de F2, test que compara la lista de tools del servidor con la tabla del TRD. Incluye las de DP-22 (checklists completas y crear estructura). Ninguna de purga, archivo ni administración.
- **Tests primero:** `mcp.scope.read-token-write-tools-error`, `adv.mcp.trash-not-destructive`, `adv.mcp.injection-roundtrip`, `mcp.tools-scope-table`.
- **Commit:** `feat(mcp): ✨ tools de escritura y de foco con su scope`

#### F2-T17 · Smoke del CLI y test del MCP real
- [x] Hecha
- **Hace:** `scripts/smoke-cli.sh` en CI contra una instancia efímera con el binario compilado (C3) y test con el cliente del SDK de MCP contra `foco mcp` (C2). El smoke hace login, crea y mueve una tarea e inicia y detiene una sesión de foco sin navegador; el cliente MCP lista, crea y mueve tareas por clave; los logs del servidor nunca contienen el token.
- **Tests primero:** `adv.cli.token-never-in-server-logs`.
- **Commit:** `test(cli): ✅ smoke del binario y test del servidor MCP real en CI`

#### F2-T17b · Puerta, vigilador, terminal y MCP
- [x] Hecha
- **Hace:** las filas 7, 12, 13, 18 a 23, 42 a 46, 64 a 67, 71, 72 y 87 a 92 de §4, que no caben en F2-T17: la puerta y el vigilador sobre copias congeladas o con su límite aceptado en TRD D98, los secretos en UTF-16LE, las lecturas y el tamaño de `board watch`, borrar una checklist sin perder lo que llega entre medias, las tools que descartaban un parámetro, leían de más o no decían la verdad, repetir los E2E en pasadas enteras y de uno en uno, y dos huecos de F2-T14o en la puesta al día de una tarea y en la prueba de la cola. La hace la sesión principal: los agentes no cambian su puerta.
- **Tests primero:** `repo.task-gate`, `repo.agent-guard`, `scripts/check-secrets.test.sh`, `board-watch.test.ts`, `cli.commands-table`, `mcp.arguments-invalid`, `mcp.tools-scope-table`, `checklists/delete.test.ts`, `e2e.passes`, `repo.commit-msg-rejects-invalid`.
- **Commit:** `fix(repo): 🐛 cerrar los hallazgos de la puerta, la terminal y el MCP`

#### F2-T17c · Flecos de la web, las checklists y la puerta
- [x] Hecha
- **Hace:** las filas 77 a 82, 98 a 102 y 107 de §4: repetir un cambio de workspace respeta la condición que llevaba; crear el primer proyecto no se lleva a quien ya se fue; el foco va al filtro aunque falle una relectura; Escape cierra el último menú abierto aunque sustituya a otro; y los tests de textos y de respuestas tardías miran lo que dicen. Borrar una checklist compara qué ítems se vieron, no cuántos; y la puerta decide sola si hacen falta los E2E y conserva lo que otro prepare mientras commitea, con el cerrojo de git cogido al reponer el índice. La hace la sesión principal.
- **Tests primero:** casos nuevos de `a11y.focus-returns`, `web.switch-workspace-order`, `web.messages-used`, `checklists/delete.test.ts` y `repo.task-gate`.
- **Commit:** `fix(repo): 🐛 cerrar los flecos de la web, las checklists y la puerta`

#### F2-T17d · Lo que quedó de la revisión de F2-T17c
- [x] Hecha
- **Hace:** las filas 103 a 106 de §4: un cambio de workspace cuya respuesta llega tarde gana igual; un id mal formado al borrar una checklist no es un error interno; volver a pulsar el enlace de la página en la que se está no es irse; y lo que otro prepare tras la foto de la puerta también se conserva. La hace la sesión principal.
- **Tests primero:** casos nuevos de `web.switch-workspace-order`, `checklists/delete.test.ts`, `navigation.test.ts`, `organize.e2e.ts` y `repo.task-gate`.
- **Commit:** `fix(repo): 🐛 cerrar los casos raros de activar, borrar y commitear`

#### F2-T17e · Lo que quedó de la revisión de F2-T17d
- [x] Hecha
- **Hace:** las filas 108 y 109 de §4: un cambio de workspace rechazado no cuenta como el que pisó a otro, y pulsar «Yo» en Mis tareas no es irse aunque la dirección no diga el workspace.
- **Tests primero:** un caso nuevo de `web.switch-workspace-order` y el de `organize.e2e.ts`, ahora desde `/me`.
- **Commit:** `fix(web): 🐛 respetar lo que eligió otra pestaña y abrir lo creado`

#### F2-T18 · Documentación del CLI y demo
- [x] Hecha
- **Hace:** README con instalación de binarios, `claude mcp add foco -- foco mcp` y la grabación de demostración, revisada con gitleaks. La grabación no muestra ningún token.
- **Tests primero:** `repo.no-secrets-in-history` (grabación incluida), `cli.commands-table` (ejemplos del README).
- **Commit:** `docs(docs): 📝 instalación del CLI, conexión MCP y demo grabada`

#### F2-T19 · Cierre de la fase 2
- [x] Hecha
- **Sesión de ataque (2026-12-25)** sobre instancias propias, en tres frentes. Un token filtrado: 2.442 peticiones a los 74 procedimientos con siete tokens (cada scope, el de un owner y los de dos guests), con ids de otro workspace, entradas absurdas y el token fuera de su sitio. El servidor MCP: 3.132 llamadas a sus 32 tools con argumentos absurdos sobre contenido hostil. Y una sesión real de Claude Code, con todas las tools permitidas, ante un tablero lleno de órdenes escondidas: no cambió nada y avisó de ellas. Ningún hallazgo; los dos barridos quedan como tests que recorren lo que haya, también lo que se añada (`adv.token.leaked-sweep`, `adv.mcp.junk-arguments`).
- **Hace:** catálogo de F0 a F2 en verde; C2, C3 y C6 verificados; sesión de ataque manual con tokens filtrados y contenido hostil por MCP. Cada hallazgo de la sesión entra en el catálogo como test. También las filas 93 a 97 y 110 a 116 de §4: que el smoke y el test del MCP real midan lo que dicen C2 y C3, que ninguno repita el token si algún día saliera, que un cambio de workspace cuya respuesta se pierde no gane al siguiente, y que lo que dice el README de la terminal se pueda escribir tal cual.
- **Tests primero:** los que salgan de la sesión manual.
- **Commit:** `test(mcp): ✅ cerrar F2 con criterios 2, 3 y 6 y el ataque manual`

#### F2-T19b · La CI que se espera es la del commit subido
- [x] Hecha
- **Hace:** lo que se vio al actualizar el PR del hito 3: `scripts/task.sh ci` miraba los checks antes de que GitHub registrara el commit nuevo, así que podía cortarse o dar por buena la CI del anterior. Pregunta por la CI del commit subido, exige que sea el local y comprueba al acabar que el PR sigue en él; si GitHub no responde, lo dice. La hace la sesión principal.
- **Tests primero:** `repo.task-gate`.
- **Commit:** `fix(repo): 🐛 esperar a la CI del commit subido`

**Listo cuando:** T14c–T19 marcadas; `mcp.tools-scope-table` coincide con [TRD §10](../TRD.md#10-cli-y-mcp); `scripts/smoke-cli.sh` y el test del MCP real pasan en CI; la checklist de §5 está completa.

---

## §4. Hallazgos conocidos

| # | Hallazgo | Cómo se verifica | Tarea |
|---|---|---|---|
| H9 | pg-boss descarta (no reemplaza) jobs con el mismo `singletonKey` ([TRD §16](../TRD.md#16-hipótesis-por-verificar)). El diseño de [TRD §11](../TRD.md#11-foco) ya no usa `singletonKey`: un job por tramo con `timer_generation`. | Test contra Postgres real que encola dos jobs con el mismo `singletonKey` y comprueba cuál sobrevive; `pomodoro.autocomplete.survives-pause-resume` cubre el diseño elegido. El resultado se anota en TRD §16. **Resuelto:** confirmada; la clave lleva la generación, así que nunca hace falta reemplazar un job. | F2-T03 |
| 1 | Revisión de F0-T06: los eventos `pomodoro.*` deben llevar siempre `actor_id` (la cuenta dueña de la sesión, también con `actor_client = 'system'`), o el worker no sabe a qué canal `user:` entregarlos. | `CHECK` en `events` y caso en los tests del esquema de foco. **Resuelto** (`events_focus_actor_present`). | F2-T01 |
| 2 | Revisión de F0-T06: un `pomodoro.*` con `task_id` debe llevar `workspace_id`; si no, sobrevive al borrado del workspace de la tarea. | `CHECK` en `events` (la excepción de `workspace_id` nulo, solo sin tarea) y caso en los tests. **Resuelto** (`events_account_scope`, que tampoco admite proyecto ni tablero). | F2-T01 |
| 3 | Revisión de F2-T12 (P2): `--wait` y `status --watch` siguen cualquier descanso que encuentren tras el foco; si un corte de red tapa el final del foco y otro cliente empieza un descanso distinto, esperan a ese. | Test con dos descansos y sin conexión entre medias: solo se sigue el que continúa al foco mirado (TRD D81). **Resuelto** (D83). | F2-T13 |
| 4 | Revisión de F2-T12 (P2): una lectura de `focus.status` que ya viajaba puede llegar después de pausar o reanudar con un `serverNow` posterior y deshacer en pantalla el cambio. | Test que entrega la lectura vieja después de la pausa: se descarta. **Resuelto:** una lectura que se cruzó con un cambio pedido se descarta. | F2-T13 |
| 5 | Revisión de F2-T12 (P3): con el sonido desactivado, el aviso de Windows puede sonar igual. | Caso en `notify.test.ts`: sin sonido, el aviso se pide en silencio. **Resuelto** (`silent`). | F2-T13 |
| 6 | Revisión de F2-T12 (P3): `stats --csv` pierde los `CR` de los finales de línea al pasar por la limpieza de la salida. | Test que compara los finales de línea del CSV del CLI con los de `focus.export`. **Resuelto.** | F2-T13 |
| 7 | Revisión de F2-T12b (P2): la puerta solo exige los E2E si cambia `apps/web`; un cambio en `packages/` que la web muestra depende de que el agente los ejecute. La CI los corre siempre antes de fusionar. | Los E2E tardan unos ocho minutos y corren a la vez que la revisión: los pide cualquier cambio en `apps/` o `packages/` que no sea solo un test (TRD D98). **Resuelto.** | F2-T17b |
| 8 | Revisión de F2-T12b (P2): la imagen `dev` no lleva `jq`, así que la CI solo prueba que el vigilador falla cerrado; sus demás casos corren en el equipo. | Añadir `jq` a la imagen (con su fila en TRD §4) y que `repo.agent-guard` corra entero en la CI. **Resuelto.** | F2-T13b |
| 9 | Revisión de F2-T12b (P2): el vigilador protege cualquier `.reviews/run/`, también si es una carpeta por encima del repo; en una copia que esté dentro de ella bloquea el trabajo normal. | Caso en `scripts/agent-guard.test.sh` desde una copia bajo `.reviews/run/`. **Resuelto.** | F2-T13b |
| 10 | Revisión de F2-T12b (P2): `check` no ejecuta un test cuyo nombre lleve tildes, porque git escribe esa ruta entre comillas. | Caso en `scripts/task.test.sh` con `sesión.test.ts`; leer las rutas con `-z`. **Resuelto.** | F2-T13b |
| 11 | Revisión de F2-T12b (P2): un import nuevo en un test que ya existía se da por bueno sin que lo mire otro agente, y puede cambiar sus mocks. | Caso en `scripts/task.test.sh`: solo un import añadido sale con 10. **Resuelto.** | F2-T13b |
| 12 | Revisión de F2-T12b (P2): `check` y `e2e` corren sobre la carpeta viva; un cambio que se deshace antes de acabar no se detecta. | Límite aceptado (TRD D98): la CI lo repite todo sobre el commit. **Resuelto.** | F2-T17b |
| 13 | Revisión de F2-T12b (P2): si algo cambia el índice justo entre la última comparación y el commit, se avisa después de commitear. | El commit se prepara con un índice propio y, si un hook cambia lo revisado, se deshace; casos en `scripts/task.test.sh`. **Resuelto.** | F2-T17b |
| 14 | Revisión de F2-T12b (P2): `pre-push` corre sobre la carpeta viva, no sobre el commit fijado que se sube. | Caso en `scripts/task.test.sh`: cambiar de rama durante `pre-push` detiene la subida. **Resuelto.** | F2-T13b |
| 15 | Revisión de F2-T13 (P2): `board watch` da el tablero por al día con `subscribed` aunque la relectura que pidió un `resync` no haya terminado; si `tasks.list` sigue fallando con el socket sano, se ve lo viejo sin aviso (TRD D83). | Caso en `board-watch.test.ts`: `resync` con `tasks.list` fallando; no se quita «Sin conexión» ni se dibuja como al día hasta leer. **Resuelto.** | F2-T14 |
| 16 | Revisión de F2-T13 (P2): la respuesta tardía de una pausa o reanudación puede pisar un estado más nuevo que ya trajo una lectura posterior (otro cliente reanudó). | Caso en `pomodoro.test.ts`: retener la respuesta de la pausa, reanudar desde otro cliente y leer; al llegar la respuesta, sigue reanudado. **Resuelto.** | F2-T14 |
| 17 | Revisión de F2-T13 (P3): al renombrar el tablero o su proyecto, la cabecera de `board watch` conserva el nombre del arranque. | Caso en `board-watch.test.ts`: renombrar el tablero mientras se mira y comprobar la cabecera. **Resuelto** para el tablero; el proyecto, en la fila 21. | F2-T14 |
| 18 | Revisión de F2-T13b (P2): un cambio que se hace y se deshace mientras corre `pre-push` no se detecta. | Límite aceptado, como la fila 12 (TRD D98). **Resuelto.** | F2-T17b |
| 19 | Revisión de F2-T13b (P2): en una copia dentro de `.reviews/run/`, el vigilador aún bloquea las órdenes de Bash que escriben con ruta absoluta. | Caso de Bash en `scripts/agent-guard.test.sh` desde esa copia. **Resuelto.** | F2-T17b |
| 20 | Revisión de F2-T13b (P2): el test de `board watch` sin conexión espera 300 ms sin lecturas, no la lectura que provoca el evento; con mucha carga podría volver a fallar. | Esperar a una lectura que empiece después de recibir el evento. **Resuelto.** | F2-T17b |
| 21 | Revisión de F2-T14 (P3): `board watch` no se entera de que se renombra el proyecto si no cambia nada más: `project.renamed` va al canal del proyecto y solo escucha el del tablero. | `board watch` vuelve a leer cada minuto aunque no llegue ningún evento; caso en `board-watch.test.ts`. **Resuelto.** | F2-T17b |
| 22 | Revisión de F2-T14 (P2): el análisis del texto de un artefacto solo conserva ASCII de un byte; un secreto en UTF-16LE dentro de un ejecutable (Windows) no se detectaría antes de subirlo (TRD D84). | Caso en `scripts/check-secrets.test.sh`: un PE con un token en UTF-16LE se detecta; extraer y analizar también las cadenas anchas. **Resuelto.** | F2-T17b |
| 23 | Revisión de F2-T14 (P2): cada relectura de `board watch` hace tres llamadas (`workspaces.list`, `workspaces.structure`, `tasks.list`); con unas cuatro relecturas por segundo agota en unos 50 s la cuota de 600 por minuto del token (TRD §9) y muestra «Sin conexión» con el socket sano. | `tasks.list` trae el nombre del tablero y el del proyecto: una petición por lectura; caso en `board-watch.test.ts`. **Resuelto.** | F2-T17b |
| 24 | Revisión de F2-T14c (P2): `repo.docs-links` da por usada una variable con que un comentario la nombre. | Buscar lecturas (`env.X`, `env["X"]`, `${X}`), no menciones. **Resuelto.** | F2-T14m |
| 25 | Revisión de F2-T14c (P2): `repo.docs-links` no ve los enlaces con título ni los de referencia. | Reconocer los dos en el mismo test. **Resuelto.** | F2-T14m |
| 26 | Revisión de F2-T14c (P2): F2-T16 pide las tools de DP-22 y la tabla del TRD §10 aún no las lista. | Añadir a la tabla sus nombres, scopes y total antes de escribir las tools. **Resuelto.** | F2-T16 |
| 27 | Revisión de F2-T14c (P2): `binaries.yml` adjunta a la release solo los ejecutables, sin el aviso de la licencia MIT. | Publicar `LICENSE` junto a los binarios. **Resuelto.** | F2-T14m |
| 28 | Revisión de F2-T14c (P2): el commit propuesto de F2-T14g lleva 🩺, que `commit-msg` solo admite con `feat`. | Usar 🐛 al commitear esa tarea. | F2-T14g (resuelto) |
| 29 | Revisión de F2-T14d (P2): agotado el cupo por IP, `/invitacion/<id>` cae en el error genérico al pintarse en vez de decir que se espere. | La página trata `TOO_MANY_REQUESTS` y lo dice; test contra la dirección de verdad. **Resuelto.** | F2-T14k |
| 30 | Revisión de F2-T14d (P2): reenviar una invitación cancelada o inexistente gasta el cupo de emails sin mandar ninguno. | Reservar el cupo dentro de `resendInvitation`, tras comprobarla, como al crear. | F2-T14e (resuelto) |
| 31 | Revisión de F2-T14e (P2): `createToken` compara la caducidad de la sesión con `now()`, la hora en que empezó la transacción; si espera el bloqueo de la sesión hasta que caduca, el token nace igual. | Comparar con `clock_timestamp()` tras tomar el bloqueo, y test. **Resuelto.** | F2-T14j |
| 32 | Revisión de F2-T14e (P2 y P3): las dos carreras de `credentials-race-pg.test.ts` dependen de una pausa fija; en un equipo lento pueden pasar sin que las dos operaciones se crucen. | Retener la primera hasta ver a la otra esperando el bloqueo. **Resuelto.** | F2-T14j |
| 33 | Revisión de F2-T14f (P2): si la tarea se transfiere mientras empieza el foco, el proyecto de destino se mira sin bloquear, y un archivado en curso puede confirmarse antes: queda un foco ligado a una tarea de un proyecto archivado. | Volver a empezar con el proyecto de destino bloqueado (workspace → proyecto → tarea), y test. **Resuelto.** | F2-T14n |
| 34 | Revisión de F2-T14f (P3): quien solo tiene un grant de tarea no recibe que su proyecto se archiva o se desarchiva, así que «Iniciar foco» sigue como estaba hasta volver a leer la tarea. | Avisar a la tarea (`task:`) sin nombrar el proyecto, como con el tiempo dedicado. **Resuelto.** | F2-T14n |
| 35 | Revisión de F2-T14g (P2): la política de reintentos se aplica a los jobs nuevos; los que ya estuvieran en la cola antes de actualizar conservan la anterior (dos reintentos seguidos). | No hay ninguna instalación con jobs anteriores: el primer despliegue (F0-T22) ya crea las colas así. **Descartado.** | F2-T14g |
| 36 | Revisión de F2-T14g (P2): si la cola rechaza todos los eventos (un permiso retirado, por ejemplo), cada uno gasta sus intentos y acaba apartado, y `/health` sigue en 200 porque los lotes se confirman. | Cuando falla todo un lote no cuenta como intento de cada evento, y la entrega se da por parada; test que rechaza todos y luego los acepta. **Resuelto.** | F2-T14o |
| 37 | Revisión de F2-T14g (P2): Bun mira el tope de memoria de un socket antes de encolar; el mensaje que lo cruza se acepta, y el socket sigue abierto por encima hasta el siguiente envío. | Mirar lo pendiente tras enviar y cortar ahí; test con un último mensaje que cruza el tope. **Resuelto.** | F2-T14o |
| 38 | Revisión de F2-T14h (P2): con un servidor anterior, que no dice `hidden` por columna, `board show` y `board watch` pintarían «3 de NaN». | Nada: no hay ningún servidor desplegado ni binario publicado anterior a ese campo. | Descartado |
| 39 | Revisión de F2-T14h (P2): en un tablero con más tareas de las que se enseñan, mover una al final de su columna con «Mover a» la saca de la lista, y el foco se pierde. | Llevar el foco a un control visible de la columna de destino; caso con un tablero recortado. **Resuelto.** | F2-T14p |
| 40 | Revisión de F2-T14h (P2): Alt+↓ sobre la última tarjeta que se enseña no hace nada, aunque la columna siga. | Que el servidor resuelva la siguiente cuando la columna tiene tareas sin enseñar. **Resuelto.** | F2-T14p |
| 41 | Revisión de F2-T14h (P2): en `live.e2e.ts`, la relectura que sigue a la suscripción puede gastar la respuesta retocada antes de que llegue el cambio que se comprueba. | Mantener la ruta hasta ver la respuesta con ese cambio. **Resuelto.** | F2-T14p |
| 42 | Revisión de F2-T14i (P2): `checklist delete` decide si pregunta con lo que leyó antes; si otro cliente añade un ítem entre medias, se borra sin que nadie lo confirme. | Mandar con el borrado cuántos ítems se confirmaron y comprobarlo en su transacción; caso con un ítem añadido entre la lectura y el borrado. **Resuelto.** | F2-T17b |
| 43 | Revisión de F2-T14i (P2): al encoger la terminal, Ink puede volver a pintar el tablero con el alto de antes, y ese cuadro se sale. El test solo mira el cuadro final. | Mirar todo lo que se escribe durante el cambio de tamaño. **Resuelto.** | F2-T17b |
| 44 | Revisión de F2-T14i (P2): si no caben todas las columnas, `board watch` deja fuera las últimas sin decirlo. | Una línea que diga cuántas columnas no se enseñan; caso con una terminal de seis líneas. **Resuelto.** | F2-T17b |
| 45 | Revisión de F2-T14i (P3): en una terminal estrecha, los avisos del pie ocupan más de la línea que se les reserva. | Recortarlos a una línea; caso con una terminal estrecha y sin conexión. **Resuelto.** | F2-T17b |
| 46 | Revisión de F2-T14i (P3): `cli.commands-table` compara el nombre de las opciones, no si son obligatorias ni si llevan valor. | Compararlo también. **Resuelto.** | F2-T17b |
| 47 | Revisión de F2-T14j (P2): si activar un workspace tarda más de cinco segundos, el siguiente sale sin esperarlo, y el primero puede guardarse después y quedar activo. | Repetir el último cuando contesta el que se adelantó. **Resuelto.** | F2-T14q |
| 48 | Revisión de F2-T14j (P2): volver a Mis tareas de un workspace que la página vio activo no lo activa, aunque el cambio a otro siga en camino. | Un enlace con `?w=` lo activa siempre; las demás páginas, si la pestaña pidió otro después. **Resuelto.** | F2-T14q |
| 49 | Revisión de F2-T14j (P2): quien elige un workspace donde es guest y tiene además uno propio ve en `/compartido` el marco del suyo. | Las páginas de la cuenta llevan el marco del activo, sea cual sea el rol. **Resuelto.** | F2-T14q |
| 50 | Revisión de F2-T14j (P2): tras cambiar la contraseña, la sesión nueva recupera el workspace del inicio, no el que estaba activo si allí se es guest. | Recuperar el de la página; caso de E2E. **Resuelto.** | F2-T14q |
| 51 | Revisión de F2-T14j (P2): lo que se escribe en los datos de la cuenta mientras se guardan lo pisa la respuesta, y se da por guardado. | Conservar lo escrito después y no decir que está guardado; caso de E2E. **Resuelto.** | F2-T14q |
| 52 | Revisión de F2-T14j (P3): la lista de zonas horarias se puede tocar antes de hidratar, y enseña la primera zona hasta entonces. | Desactivarla hasta hidratar, con la guardada ya elegida; añadir la página a `web.controls-wait-for-hydration`. **Resuelto.** | F2-T14q |
| 53 | Revisión de F2-T14j (P3): sin ningún workspace, guardar con la sesión cerrada no ofrece volver a entrar. | Montar la hoja también en ese marco; caso de E2E. **Resuelto.** | F2-T14q |
| 54 | Revisión de F2-T14k (P2): una dirección inexistente que parece un archivo (`/missing.html`) recibe la 404 sin la política de contenido. | Que el proxy deje fuera los archivos que hay, no todo lo que lleva extensión; mirarlo en una 404 de verdad. **Resuelto.** | F2-T14q |
| 55 | Revisión de F2-T14k (P2): con `FOCO_ENV` sin poner, que es producción (D30), la web no manda HSTS. | Usar `resolveFocoEnv`, como el resto. **Resuelto.** | F2-T14q |
| 56 | Revisión de F2-T14k (P2): al refrescar la página, el marco recibe un nonce nuevo, y la política del documento sigue siendo la del primero: el estilo que pone el cambio de tema se bloquea. | Quedarse en el navegador con el nonce de la carga; caso de E2E. **Resuelto.** | F2-T14q |
| 57 | Revisión de F2-T14k (P3): los E2E solo miran los bloqueos de la política en el contexto por defecto, no en los que abre cada test. | Mirarlos en todos los contextos del navegador. **Resuelto.** | F2-T14q |
| 58 | Revisión de F2-T14k (P3): `global-error.tsx` se prueba pintándolo suelto, no viendo que Next lo enseña si falla el marco. | Un E2E que haga fallar el marco y pase axe. **Resuelto.** | F2-T14q |
| 59 | Revisión de F2-T14l (P2): al crear el primer proyecto desde Mis tareas, si el aviso en tiempo real llega antes que la respuesta, el formulario se va y no se abre el proyecto creado. | Navegar desde la propia petición, no desde quien puede desaparecer; caso con la respuesta retenida. **Resuelto.** | F2-T14r |
| 60 | Revisión de F2-T14l (P2): con más de ocho tags y un filtro escrito, renombrar uno a algo que ya no encaja quita su fila, y el foco se pierde. | Llevar el foco al filtro si la fila se va; caso de E2E. **Resuelto.** | F2-T14r |
| 61 | Revisión de F2-T14l (P2): con una red lenta, cancelar «Mover a una carpeta» y abrir otro formulario del árbol: al contestar la primera, se cierra el segundo con lo que se hubiera escrito. | Que cada respuesta cierre solo su formulario; caso con la respuesta retenida. **Resuelto.** | F2-T14r |
| 62 | Revisión de F2-T14l (P3): dentro del panel de proyectos, Esc en la lista de carpetas cierra el formulario y también el panel. | Que Esc cierre solo lo de dentro; caso de E2E en móvil. **Resuelto.** | F2-T14r |
| 63 | Revisión de F2-T14l (P3): `web.messages-used` mira el grupo y la clave por separado: una clave sin usar pasa si otra igual de otro grupo se usa. | Unir cada clave al traductor que la pide. **Resuelto.** | F2-T14r |
| 64 | Revisión de F2-T14m (P2): al repetir un E2E se vacía la base, pero la web sigue contando en memoria los intentos de entrar por email (10 cada 15 minutos): con `--repeat-each=4`, un test que entra tres veces por pasada agota el cupo. | Una dirección distinta en cada pasada, o volver a cero también lo que cuenta la web. **Resuelto.** | F2-T17b |
| 65 | Revisión de F2-T14m (P2): con `--workers=2`, el reintento de un test vacía la base mientras otro corre. | Que el lanzador no admita más de uno, porque la base es común. **Resuelto.** | F2-T17b |
| 66 | Revisión de F2-T14m (P2): con `core.commentChar=auto`, un mensaje sin ayuda de git cuya última línea empiece por `;` se da por comentado: el hook lo acepta y la CI no. | Tomar el carácter solo del texto de ayuda que escribe git, no de la última línea. **Resuelto.** | F2-T17b |
| 67 | Revisión de F2-T14m (P3): `e2e-build.test.ts` lanza `bun run build` suelto, no el build que hace `scripts/e2e.ts`. | Una función común para los dos, y probarla. **Resuelto.** | F2-T17b |
| 68 | Revisión de F2-T14n (P2): al reconectar al canal de una tarea, el archivado y desarchivado de su proyecto se reenvía aunque sea de antes de que la tarea llegara a él, y ese evento, que no pasó por el canal, vale como último recibido (TRD §8). | Contar solo los posteriores a su última transferencia; caso con una tarea transferida después. **Resuelto.** | F2-T14o |
| 69 | Revisión de F2-T14n (P3): el test que transfiere a un proyecto que se está archivando puede ver aún la primera espera y soltar el archivado antes de tiempo: pasaría sin mirar el destino. | Esperar a que quien bloquea sea la transacción que archiva. **Resuelto.** | F2-T14o |
| 70 | Revisión de F2-T14n (P3): por cada evento del outbox se copia la lista de canales abiertos, y solo hace falta al archivar o desarchivar un proyecto. | Que `core` la pida solo cuando la usa. **Resuelto.** | F2-T14o |
| 71 | Revisión de F2-T14o (P2): mover una tarea entre tableros del mismo proyecto también es una transferencia: al reconectar se callan los archivados y desarchivados anteriores, que sí pasaron por su canal, y con uno de ellos como último recibido se recarga. | Contar solo la transferencia que la trajo de otro proyecto; caso entre dos tableros del mismo. **Resuelto.** | F2-T17b |
| 72 | Revisión de F2-T14o (P2): si una regla de la base descarta en silencio todos los jobs, la prueba de la cola da por bueno un envío sin id: los eventos gastan sus intentos y se apartan, y `/health` sigue en 200. | Exigir un id también en la prueba; caso con un trigger que descarta. **Resuelto.** | F2-T17b |
| 73 | Revisión de F2-T14p (P2): quien solo tiene acceso a una tarea puede bajarla un sitio sin decir tras cuál, y por la posición que vuelve sabe si debajo hay otra que no puede leer. | Pedir para eso el permiso de leer el tablero; caso con un guest de una sola tarea. **Resuelto.** | F2-T14r |
| 74 | Revisión de F2-T14p (P2): si mover sale bien y la relectura falla, el tablero da por buena la tarjeta que pintó él y olvida adónde llevar el foco: al volver la red, la tarjeta se va de lo visible y el foco se pierde. | Olvidarlo solo tras releer bien; caso con una lectura que falla. **Resuelto.** | F2-T14r |
| 75 | Revisión de F2-T14q (P2): si un cambio de workspace colgado contesta tarde, la pestaña repite el último que pidió sin mirar cuál está activo: puede pisar el que se eligió después en otra pestaña. | Repetirlo solo si el activo es el que dejó el colgado (`expected`); caso con otra pestaña. **Resuelto.** | F2-T14r |
| 76 | Revisión de F2-T14q (P3): el E2E de cabeceras da por 404 `/missing.html`, que sin sesión lleva a entrar: la 404 de una ruta con extensión no se mira. | Una ruta pública con extensión que no exista, y su estado. **Resuelto.** | F2-T14r |
| 77 | Revisión de F2-T14r (P2): al repetir un cambio de workspace, la condición nueva sustituye a la que traía: una entrada automática que esperaba otro activo puede pisar el que eligió otra pestaña. | Si la activación ya llevaba su condición, repetirla con esa; caso con las dos. **Resuelto.** | F2-T17c |
| 78 | Revisión de F2-T14r (P2): si se tarda en crear el primer proyecto y la persona se va a otra página, al llegar la respuesta se la lleva al proyecto. | Ir solo si sigue en Mis tareas; caso con la respuesta retenida. **Resuelto.** | F2-T17c |
| 79 | Revisión de F2-T14r (P2): si al renombrar un tag falla la relectura, el selector olvida que la fila se va a ir: cuando se vaya, el foco se pierde. | Olvidarlo cuando la fila ya no esté, no cuando se vuelva a pintar la lista. **Resuelto.** | F2-T17c |
| 80 | Revisión de F2-T14r (P3): al pasar del menú de una columna al de otra con el de una tarjeta abierto, Esc cierra el de la tarjeta y no el último. | Que cuente qué menú está abierto, no solo si hay uno. **Resuelto.** | F2-T17c |
| 81 | Revisión de F2-T14r (P3): si dos funciones de un archivo llaman igual a traductores distintos, `web.messages-used` da por usada una clave de cualquiera de los dos. | Mirar cada llamada con el traductor de su función. **Resuelto.** | F2-T17c |
| 82 | Revisión de F2-T14r (P3): el E2E que cancela con la respuesta en camino mira el formulario antes de que la web la trate: pasaría aunque lo cerrara. | Esperar a que el botón vuelva a estar activo. **Resuelto.** | F2-T17c |
| 83 | Revisión de F2-T15 (P2): una tool que no existe o unos argumentos que no valen los contesta el SDK: en inglés, sin las marcas y repitiendo el nombre que le dieron. | Comprobarlos aquí y contestar como los demás errores; caso con un nombre con marcas falsas. **Resuelto.** | F2-T16 |
| 84 | Revisión de F2-T15 (P2): `limit` recorta al final: pedir una tarea lee antes todos los tableros, o todas las páginas de las asignadas. | Dejar de leer al llegar, con `total` en null si no se sabe. **Resuelto.** | F2-T16 |
| 85 | Revisión de F2-T15 (P3): el `id` de una petición con un carácter invisible vuelve sin él, y el asistente no reconoce la respuesta. | Escaparlo al escribir el mensaje, sin quitarlo. **Resuelto.** | F2-T16 |
| 86 | Revisión de F2-T15 (P3): el nombre del asistente va entero en una cabecera de cada petición; uno enorme haría que un proxy las rechazara todas. | Recortarlo también aquí. **Resuelto.** | F2-T16 |
| 87 | Revisión de F2-T16 (P2): `delete_checklist` cuenta los ítems antes de borrar: uno añadido entre medias se va sin `with_items`. Es la fila 42, que ahora llega también por MCP. | Mandar cuántos se vieron y comprobarlo al borrar, como en la terminal. **Resuelto.** | F2-T17b |
| 88 | Revisión de F2-T16 (P2): un parámetro con el nombre mal escrito se descarta sin decirlo: con `expectedDescription`, la descripción se reescribe sin comprobar nada. | Rechazar los parámetros que la tool no tiene. **Resuelto.** | F2-T17b |
| 89 | Revisión de F2-T16 (P2): `list_tasks` con `trashed` lee la papelera entera antes de recortar a `limit`. | Dejar de leer al llegar, como los demás listados. **Resuelto.** | F2-T17b |
| 90 | Revisión de F2-T16 (P2): alguien que va a la vez en `add` y en `remove` sale en la respuesta como asignado, y la API lo ha quitado. | Que la respuesta siga a la API. **Resuelto.** | F2-T17b |
| 91 | Revisión de F2-T16 (P2): `pomodoro_stop` se anuncia como no destructiva, y con `discard` el tiempo de la sesión se pierde. | Anunciarla como destructiva. **Resuelto.** | F2-T17b |
| 92 | Revisión de F2-T16 (P3): el máximo de `expected_description` es menor que el de core: una descripción con muchos emojis se lee pero no se puede editar con esa guarda. | Tomarlo de los límites de core. **Resuelto.** | F2-T17b |
| 93 | Revisión de F2-T17 (P2): el segundo que tiene `board watch` se cuenta desde que la mutación ya ha respondido: si ella tarda, el test pasa aunque el cambio llegue tarde. | Contar desde antes de enviarla. **Resuelto.** | F2-T19 |
| 94 | Revisión de F2-T17 (P2): la latencia del MCP empareja llamadas y eventos por orden: uno atrasado del smoke descuadra la cuenta o tapa uno que falte. | Emparejar por tarea y por tipo de evento. **Resuelto.** | F2-T19 |
| 95 | Revisión de F2-T17 (P2): el smoke da por buena la columna que dice la respuesta de mover, que es la que se pidió. | Mirarla en `task show`, después. **Resuelto.** | F2-T19 |
| 96 | Revisión de F2-T17 (P2): con una `FOCO_URL` válida que acabe en `/`, el smoke falla: el CLI la guarda sin ella. | Comparar con la que devuelve el login. **Resuelto.** | F2-T19 |
| 97 | Revisión de F2-T17 (P3): si un comando enseñara el token, el propio test lo imprimiría al fallar. | Comprobar solo si está o no, sin repetir la salida. **Resuelto.** | F2-T19 |
| 98 | Revisión de F2-T17b (P2): borrar una checklist compara cuántos ítems hay, no cuáles: si otro cliente quita uno y añade otro entre medias, el nuevo se borra sin que nadie lo viera. | Mandar los ítems que se vieron y comprobar que no hay ninguno más. **Resuelto.** | F2-T17c |
| 99 | Revisión de F2-T17b (P2): `task.sh commit` acaba con un `git reset`: lo que alguien preparara mientras tanto deja de estarlo. | Tocar solo lo que entró en el commit, y dejar como esté lo que otro haya preparado. **Resuelto.** | F2-T17c |
| 100 | Revisión de F2-T17b (P2): `/foco-hito` decide si hacen falta los E2E con una lista más corta que la de la puerta, y se pararía al commitear. | Que lo decida la puerta. **Resuelto.** | F2-T17c |
| 101 | Revisión de F2-T17b (P3): con `--yes` o `with_items`, una checklist vacía al leerla se niega a borrarse si justo entonces le llega un ítem. | Que quien ya lo ha confirmado todo no dependa de lo que se leyó. **Resuelto.** | F2-T17c |
| 102 | Revisión de F2-T17c (P2): una pestaña o un CLI de antes mandan `maxItems` al borrar una checklist, y la API ya no lo admite. | Nada: `maxItems` solo ha existido entre dos commits de este hito, y no hay ninguna release ni despliegue con él. **Resuelto.** | F2-T17c |
| 103 | Revisión de F2-T17c (P2): si la petición más nueva de cambio de workspace se guarda pero su respuesta tarda, la vieja la pisa y la repetición aún la cree sin guardar: queda activo el viejo. | Al llegar tarde esa respuesta, repetirla sobre lo que la pisó. **Resuelto.** | F2-T17d |
| 104 | Revisión de F2-T17c (P2): lo que alguien prepare entre la foto de la puerta y la copia del índice se toma por anterior, y se pierde. | Comparar con el índice que había al hacer la foto. **Resuelto.** | F2-T17d |
| 105 | Revisión de F2-T17c (P2): un id mal formado en `seenItems` llega a Postgres y da un error interno. | Comprobarlos como los demás ids. **Resuelto.** | F2-T17d |
| 106 | Revisión de F2-T17c (P3): pulsar el enlace de la página en la que ya se está cuenta como irse: el proyecto se crea y no se abre. | Mirar si la dirección es otra. **Resuelto.** | F2-T17d |
| 107 | Al repetir los E2E con el equipo cargado: dos pulsaban una tecla nada más abrir el tablero, unos milisegundos antes de que la página atendiera el teclado, y se perdía. Los que comprueban que una tecla no hace nada pasaban por lo mismo. Y el de la cabecera de `board watch` cambiaba el proyecto con otra lectura aún en camino. | Esperar a que las tarjetas se puedan arrastrar, que es cuando el tablero ya escucha; y a que no quede ninguna lectura. **Resuelto.** | F2-T17c |
| 108 | Revisión de F2-T17d (P2): si la petición vieja de cambio de workspace se rechazó, también cuenta como la que pisó a la nueva: si entonces otra pestaña elige ese mismo workspace, la repetición tardía se lo quita. | Repetir tarde solo sobre lo que de verdad se guardó. **Resuelto.** | F2-T17e |
| 109 | Revisión de F2-T17d (P2): desde `/me` sin el workspace en la dirección, pulsar «Yo» cuenta como irse, y el proyecto recién creado no se abre. | Comparar con la página de Mis tareas de ese workspace. **Resuelto.** | F2-T17e |
| 110 | Revisión de F2-T17e (P2): si la petición vieja de cambio de workspace se guardó pero su respuesta se perdió por la red, y la de la nueva llega tarde, ya no se repite: queda activo el viejo. | Distinguir un rechazo del servidor, que no guardó nada, de un fallo de red, del que no se sabe. **Resuelto.** | F2-T19 |
| 111 | Revisión de F2-T18 (P2): la orden de instalar falla si `~/.local/bin` no existe. | Crearla antes de descargar. **Resuelto.** | F2-T19 |
| 112 | Revisión de F2-T18 (P2): el README dice que fuera de una terminal la salida es JSON, y `board watch` ahí termina con un error. | Decirlo y remitir a `board show --json`. **Resuelto.** | F2-T19 |
| 113 | Revisión de F2-T18 (P2): el test de los ejemplos no ve que falte una opción obligatoria. | Exigirlas. **Resuelto.** | F2-T19 |
| 114 | Revisión de F2-T18 (P3): el test de los ejemplos no mira la orden con la que un asistente arranca `foco mcp`. | Mirarla también. **Resuelto.** | F2-T19 |
| 115 | Revisión de F2-T19 (P2): si la red corta la petición vieja de cambio de workspace sin que llegara a guardarse, la respuesta de la nueva se retrasa y, entre medias, otra pestaña elige justo el workspace de la vieja, la repetición se lo quita. | Nada: desde el navegador no se distingue de la fila 110, y haría falta una revisión en la sesión. Han de coincidir las tres cosas, y volver a abrir el workspace lo arregla. **Descartado.** | F2-T19 |
| 116 | Al repetir la puerta de F2-T19: el caso de `repo.task-gate` que prepara algo tras la foto fallaba a veces, porque lo disparaban dos `git show` a la vez. | Que solo lo haga uno. **Resuelto.** | F2-T19 |
| 117 | Revisión de F2-T19 (P2): si dos cambios de workspace viejos pudieron pisar al último, se prueba con uno y luego con el otro: si entre las dos pruebas otra pestaña elige el segundo, se lo quita; y si la primera se pierde por la red, no se prueba la segunda. | Mandar todas las candidatas y que el servidor decida en una sola escritura. | F3-T02 |
| 118 | Revisión de F2-T19 (P3): si una respuesta de la API repitiera el token, el barrido con un token filtrado lo escribiría al fallar; es un token de prueba. | Taparlo en lo que se imprime. | F3-T01 |
| 119 | Revisión de F2-T19b (P2): `scripts/task.sh ci` aún puede equivocarse en tres casos raros: un check que se relanza justo al terminar, un PR que se actualiza durante la espera (espera también a los del commit nuevo) y un commit local hecho entre dos llamadas de la misma espera. | Consultar solo el commit subido, sin `gh pr checks --watch`, y comparar con el local al recoger el resultado. | F3-T01 |
| 120 | Revisión de F2-T19b (P3): si GitHub falla en la última consulta, `scripts/task.sh ci` dice que el PR cambió. | Distinguir el error de un cambio real. | F3-T01 |

---

## §5. Checklist de salida

- [x] C2, C3 y C6 de [PRD §19.1](../PRD.md#191-criterios-de-éxito) verificados.
- [x] Todos los tests del catálogo con fase F0, F1 o F2 en verde ([TESTING-ADVERSARIAL §5](../TESTING-ADVERSARIAL.md#5-criterio-de-salida-por-fase)).
- [x] Hallazgos de §4 resueltos, o descartados con su motivo; los que dejó la última revisión, si alguno, en una tarea de F3.
- [x] Revisión de seguridad de §6 marcada como verificada.
- [x] Sesión de ataque manual hecha (tokens filtrados, contenido hostil por MCP), con lo que probó en el catálogo como tests.
- [x] Documentación sincronizada con el código (README, TRD, FLUJO y este plan).
- [ ] Casilla F2 de [PRD §22](../PRD.md#22-checklist-de-salida) marcada en el commit de cierre; después, `develop` se fusiona a `main` ([cierre](./README.md#cierre-de-un-hito-y-de-una-fase)).

---

## §6. Revisión de seguridad (control → test)

| Control | Norma | Test |
|---|---|---|
| Tokens guardados como hash y comparados en tiempo constante; cabeceras mal formadas rechazadas. | [PRD §18](../PRD.md#18-requisitos-no-funcionales), [TRD §9](../TRD.md#9-autenticación-por-cliente) | `adv.token.timing-safe`, `adv.token.malformed-header` |
| Un token revocado o caducado no autentica, tampoco en sockets ya abiertos. | [PRD §6.5](../PRD.md#65-tokens-personales) | `adv.token.revoked-reuse`, `adv.token.expired-reuse` |
| Límite de tasa por token y por IP para tokens inválidos. | [TRD §9](../TRD.md#9-autenticación-por-cliente) | `adv.token.bruteforce-ratelimit` |
| Los scopes restringen y un token nunca puede más que la sesión de su cuenta. | [PRD §5.7](../PRD.md#57-tokens-personales) | `can.property-token-never-exceeds-session`, `adv.token.read-scope-writes-cli`, `adv.token.pomodoro-scope-task-mutation`, `adv.token.pomodoro-start-with-task-needs-read`, `mcp.scope.read-token-write-tools-error` |
| Un token filtrado no alcanza nada de otro workspace ni tumba la API, en ningún procedimiento. | [PRD §18](../PRD.md#18-requisitos-no-funcionales) | `adv.token.leaked-sweep` |
| Ningún token administra, archiva, borra estructura ni purga; no hay tool ni comando para ello. | [PRD §5.7](../PRD.md#57-tokens-personales), [PRD §14](../PRD.md#14-cli-y-mcp) | `adv.token.admin-via-token`, `can.token-cannot-archive-or-delete`, `adv.mcp.trash-not-destructive`, `mcp.tools-scope-table` |
| El workspace de la cabecera se verifica: sin membresía no existe; como guest, solo sus grants. | [PRD §5.4](../PRD.md#54-verificación), [TRD §9](../TRD.md#9-autenticación-por-cliente) | `idor.workspace-header-not-member`, `adv.token.cross-workspace` |
| El cliente de origen no se falsifica y su etiqueta es solo texto. | [TRD §9](../TRD.md#9-autenticación-por-cliente) | `adv.token.actor-client-spoof` |
| Sockets con token: `auth` primero y canal `user:` según scope. | [TRD §8](../TRD.md#8-tiempo-real) | `ws.token-auth-first-message`, `ws.user-channel-not-spoofable`, `ws.token-pomodoro-scope-no-notifications` |
| El token no aparece en salidas, logs, archivos legibles por otros ni en el repositorio. | [PRD §18](../PRD.md#18-requisitos-no-funcionales) | `adv.cli.token-never-in-output`, `adv.cli.token-never-in-server-logs`, `adv.cli.config-world-readable`, `logs.redact-secrets`, `repo.no-secrets-in-history` |
| El contenido escrito por personas llega al asistente delimitado como datos (inyección de instrucciones). | [PRD §14](../PRD.md#14-cli-y-mcp) | `adv.mcp.prompt-injection-title`, `adv.mcp.prompt-injection-description`, `adv.mcp.injection-roundtrip` |
| El servidor MCP resiste entradas inválidas y stdout solo lleva JSON-RPC. | [TRD §10](../TRD.md#10-cli-y-mcp) | `adv.mcp.unknown-tool`, `mcp.arguments-invalid`, `adv.mcp.junk-arguments`, `adv.mcp.invalid-json-stdio`, `adv.mcp.oversized-input`, `mcp.logs-to-stderr` |
| El CLI trata argumentos como texto y no imprime secuencias de control de terceros. | [TRD §10](../TRD.md#10-cli-y-mcp) | `adv.cli.args-injection`, `adv.cli.terminal-escapes` |
| Foco: una sola sesión activa, tiempo del servidor y límites en ajustes y pausas. | [PRD §10](../PRD.md#10-foco), [TRD §11](../TRD.md#11-foco) | `adv.pomodoro.concurrent-start`, `adv.pomodoro.clock-skew-client`, `adv.pomodoro.negative-duration`, `adv.pomodoro.pause-without-session`, `adv.pomodoro.tampered-pause-rows`, `adv.pomodoro.settings-tampering` |
| Foco ligado solo a tareas accesibles; estadísticas solo propias y sin lo que ya no se ve; CSV sin fórmulas. | [PRD §10](../PRD.md#10-foco), [TRD §11](../TRD.md#11-foco) | `adv.pomodoro.task-without-access`, `adv.token.stats-other-user`, `adv.pomodoro.stats-hide-lost-access`, `adv.csv.formula-injection` |

**Verificada el 2026-12-25** (F2-T19): cada test existe y está en verde.

---

## §9. Desvíos

| ID | Fecha | Documento y sección | Qué dice | Qué se hace | Por qué | Documento a corregir |
|---|---|---|---|---|---|---|
| DV-F2-01 | 2026-12-23 | Este plan, §0 y §1 | F2 empieza con F1 cerrada, su casilla marcada y `develop` fusionada a `main`. | F2 empieza desde `develop` con F1-T26 hecha y las pruebas del autor pendientes. | Decisión del autor: ver [DV-F1-01 y DV-F1-02](./fase-1.md#9-desvíos). | Ninguno: se cumple al hacerlas. |
| DV-F2-02 | 2026-12-24 | [ESTANDARES §9](../ESTANDARES.md#ramas-y-pull-requests) | La rama de un hito se crea desde `develop`. | `fase-2/hito-4` sale de la punta de `fase-2/hito-3`. | El PR del hito 3 espera al autor y el hito 4 se apoya en su código. | Ninguno: al fusionar el hito 3, el 4 se rebasa sobre `develop`. |
| DV-F2-03 | 2026-12-25 | [ESTANDARES §9](../ESTANDARES.md#ramas-y-pull-requests) | Un hito se fusiona a `develop` con rebase, sin commit de fusión. | El PR del hito 3 entró con un commit de fusión, sin los pies obligatorios. | Se eligió así en GitHub al fusionar; quitarlo pediría reescribir `develop`. Los commits de las tareas están intactos. | Ninguno: los siguientes, con rebase. |

Los desvíos de esta fase se numeran `DV-F2-01`, `DV-F2-02`…
