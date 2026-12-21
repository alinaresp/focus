# Plan F2 · Foco, CLI y MCP

> Objetivo ([PRD §8](../PRD.md#8-fases-de-entrega)): ajustes y ciclo de foco, sesiones con pausa, avisos, estadísticas y CSV, tiempo dedicado; tokens personales; binario `foco` con `board watch` y `pomodoro start --wait`; servidor `foco mcp`. Cierra los criterios 2, 3 y 6. Ciclo de cada tarea: [README del plan](./README.md).

| Hito | Tareas | Rama |
|---|---|---|
| 1 · Foco | T01–T05 | `fase-2/hito-1` |
| 2 · Tokens y API para clientes | T06–T09 | `fase-2/hito-2` |
| 3 · Binario `foco` | T10–T14 | `fase-2/hito-3` |
| 4 · Servidor MCP y cierre | T15–T19 | `fase-2/hito-4` |

---

## Hito 1 · Foco

### F2-T01 · Esquema de foco
- [ ] Hecha
- **Hito:** 1.
- **Hace:** `pomodoro_settings`, `pomodoro_sessions` (con `CHECK` de descanso sin tarea e índice de una sesión activa) y `pomodoro_pauses` ([TRD §5](../TRD.md#5-modelo-de-datos)).
- **Tests primero:** `pomodoro.break-never-linked-to-task`, `adv.pomodoro.tampered-pause-rows`.
- **Commit:**
  ```
  feat(db): 🗃️ esquema de ajustes, sesiones y pausas de foco

  - Una sola sesión activa por cuenta mediante índice parcial.
  - Los descansos no se ligan a tareas; las pausas no pueden solaparse.

  Tests: pomodoro.break-never-linked-to-task, adv.pomodoro.tampered-pause-rows
  Revisión: Codex (…)
  Refs: F2-T01
  ```

### F2-T02 · Ciclo de vida de una sesión
- [ ] Hecha
- **Hito:** 1.
- **Hace:** iniciar (foco o descanso, con o sin tarea), pausar, reanudar, detener (cuenta los minutos reales) y descartar; tiempo calculado con marcas del servidor y `serverNow` en cada respuesta ([TRD §11](../TRD.md#11-foco)).
- **Tests primero:** `adv.pomodoro.concurrent-start`, `adv.pomodoro.negative-duration`, `adv.pomodoro.pause-without-session`, `adv.pomodoro.task-without-access`, `pomodoro.stop-counts-discard-does-not`.
- **Commit:**
  ```
  feat(core): 👔 ciclo de vida de sesiones de foco y descansos

  - Iniciar, pausar, reanudar, detener y descartar con tiempo del servidor.
  - Detener cuenta los minutos reales; descartar no suma tiempo dedicado.

  Tests: adv.pomodoro.concurrent-start, adv.pomodoro.negative-duration,
    adv.pomodoro.pause-without-session, adv.pomodoro.task-without-access,
    pomodoro.stop-counts-discard-does-not
  Revisión: Codex (…)
  Refs: F2-T02
  ```

### F2-T03 · Autocompletado y ciclo automático
- [ ] Hecha
- **Hito:** 1.
- **Hace:** job `pomodoro.complete` en pg-boss reprogramado al pausar y reanudar (verifica H9 y anota el resultado en el TRD), inicio automático de descanso y de foco según ajustes.
- **Tests primero:** `pomodoro.autocomplete.survives-pause-resume`.
- **Commit:**
  ```
  feat(worker): 🧵 autocompletar sesiones de foco con jobs reprogramables

  - Un job por tramo: pausar lo cancela y reanudar crea otro (H9 resuelta en TRD).
  - Inicio automático de descanso y de foco según los ajustes de la cuenta.

  Tests: pomodoro.autocomplete.survives-pause-resume
  Revisión: Codex (…)
  Refs: F2-T03
  ```

### F2-T04 · Ajustes, estadísticas, CSV y tiempo dedicado
- [ ] Hecha
- **Hito:** 1.
- **Hace:** ajustes con límites, estadísticas de la cuenta en todos sus workspaces (días en la zona de la cuenta), tareas sin acceso ocultas, CSV con fórmulas neutralizadas y tiempo dedicado por tarea.
- **Tests primero:** `adv.pomodoro.settings-tampering`, `adv.token.stats-other-user`, `adv.pomodoro.stats-hide-lost-access`, `adv.csv.formula-injection`.
- **Commit:**
  ```
  feat(core): ✨ ajustes, estadísticas, CSV y tiempo dedicado de foco

  - Estadísticas solo de la propia cuenta, por día en su zona horaria.
  - Tareas sin acceso aparecen como "Tarea sin acceso"; los minutos se conservan.
  - CSV con celdas peligrosas neutralizadas.

  Tests: adv.pomodoro.settings-tampering, adv.token.stats-other-user,
    adv.pomodoro.stats-hide-lost-access, adv.csv.formula-injection
  Revisión: Codex (…)
  Refs: F2-T04
  ```

### F2-T05 · Foco en la web
- [ ] Hecha
- **Hito:** 1.
- **Hace:** `/foco`, widget en la barra lateral, chip "En foco" en la tarjeta, sonido y notificación del navegador, `/foco/estadisticas` con chart.js y `/ajustes/foco` ([FLUJO §12](../FLUJO.md#12-foco-en-la-web)); sesión compartida en vivo por el canal `user:`.
- **Tests primero:** `adv.pomodoro.clock-skew-client`, `pomodoro.drift-under-1s`.
- **Commit:**
  ```
  feat(web): ✨ pantalla de foco, widget, estadísticas y ajustes

  - Contador que solo muestra el tiempo del servidor corregido por desfase.
  - Botón Detener y opción Descartar; propuesta de descanso al terminar.
  - Estadísticas con chart.js y exportación CSV.

  Tests: adv.pomodoro.clock-skew-client, pomodoro.drift-under-1s
  Revisión: Codex (…)
  Refs: F2-T05
  ```

---

## Hito 2 · Tokens y API para clientes

### F2-T06 · Tokens personales en el núcleo
- [ ] Hecha
- **Hito:** 2.
- **Hace:** tabla `api_tokens`, crear (valor `foco_pat_` mostrado una vez), revocar y verificar por hash con comparación en tiempo constante; `last_used_at`.
- **Tests primero:** `adv.token.timing-safe`, `adv.token.revoked-reuse`, `adv.token.expired-reuse`, `adv.token.malformed-header`.
- **Commit:**
  ```
  feat(core): 🛂 tokens personales con hash, caducidad y revocación

  - Valor foco_pat_ de 32 bytes mostrado una sola vez; se guarda su SHA-256.
  - Comparación en tiempo constante; revocados y caducados nunca autentican.

  Tests: adv.token.timing-safe, adv.token.revoked-reuse, adv.token.expired-reuse,
    adv.token.malformed-header
  Revisión: Codex (…)
  Refs: F2-T06
  ```

### F2-T07 · Actor de token en la API
- [ ] Hecha
- **Hito:** 2.
- **Hace:** contexto tRPC con `Authorization`, `X-Foco-Workspace`, `X-Foco-Client` y `X-Foco-Client-Label` ([TRD §9](../TRD.md#9-autenticación-por-cliente)); filtro por scopes; límites por token e IP.
- **Tests primero:** `adv.token.bruteforce-ratelimit`, `adv.token.pomodoro-scope-task-mutation`, `adv.token.admin-via-token`, `adv.token.cross-workspace`, `idor.workspace-header-not-member`, `adv.token.actor-client-spoof`, `adv.token.pomodoro-start-with-task-needs-read`, `can.property-token-never-exceeds-session`, `can.token-cannot-archive-or-delete`.
- **Commit:**
  ```
  feat(api): 🛂 autenticación por token con scopes y workspace por cabecera

  - Actor de token con cliente cli o mcp; cualquier otro valor responde 400.
  - Scopes antes que membresía; ningún token administra, archiva ni purga.
  - Límite por token y por IP para tokens inválidos.

  Tests: adv.token.bruteforce-ratelimit, adv.token.pomodoro-scope-task-mutation,
    adv.token.admin-via-token, adv.token.cross-workspace, idor.workspace-header-not-member,
    adv.token.actor-client-spoof, adv.token.pomodoro-start-with-task-needs-read,
    can.property-token-never-exceeds-session, can.token-cannot-archive-or-delete
  Revisión: Codex (…)
  Refs: F2-T07
  ```

### F2-T08 · Tokens en la web
- [ ] Hecha
- **Hito:** 2.
- **Hace:** `/ajustes/tokens` con alta (nombre, scopes, caducidad), valor visible una vez y revocación que cierra sus sockets ([FLUJO §13](../FLUJO.md#13-token-personal)).
- **Tests primero:** `adv.token.revoked-reuse` (E2E con socket abierto), `logs.redact-secrets` (creación de token).
- **Commit:**
  ```
  feat(web): ✨ crear y revocar tokens personales desde ajustes

  - El valor se muestra una sola vez con botón de copiar.
  - Revocar cierra al instante los sockets abiertos con ese token.

  Tests: adv.token.revoked-reuse, logs.redact-secrets
  Revisión: Codex (…)
  Refs: F2-T08
  ```

### F2-T09 · WebSocket con token
- [ ] Hecha
- **Hito:** 2.
- **Hace:** mensaje `auth` como primer mensaje para sockets sin cookie, con plazo de 5 s; canal `user:` con scope `read` o `pomodoro`.
- **Tests primero:** `ws.token-auth-first-message`, `ws.user-channel-not-spoofable` (con token), `ws.token-pomodoro-scope-no-notifications`.
- **Commit:**
  ```
  feat(worker): 🛂 autenticar sockets del CLI con token

  - Sin cookie, el socket debe enviar auth en 5 s o se cierra.
  - Canal user accesible con scope read o pomodoro.

  Tests: ws.token-auth-first-message, ws.user-channel-not-spoofable,
    ws.token-pomodoro-scope-no-notifications
  Revisión: Codex (…)
  Refs: F2-T09
  ```

---

## Hito 3 · Binario `foco`

### F2-T10 · Esqueleto del CLI, sesión y configuración
- [ ] Hecha
- **Hito:** 3.
- **Hace:** `packages/cli` con commander, `auth login|logout|whoami`, `workspace list|use`, archivo de credenciales 0600 con `env-paths`, variables `FOCO_*`, `--json` por defecto fuera de terminal y códigos de salida de [TRD §10](../TRD.md#10-cli-y-mcp).
- **Tests primero:** `adv.cli.config-world-readable`, `adv.cli.token-never-in-output`, `adv.cli.args-injection`.
- **Commit:**
  ```
  feat(cli): ✨ binario foco con login, workspaces y códigos de salida

  - Credencial en un archivo 0600 en la ruta de configuración del sistema.
  - Salida legible o --json; códigos de salida 0 a 5.
  - El token nunca aparece en ninguna salida.

  Tests: adv.cli.config-world-readable, adv.cli.token-never-in-output, adv.cli.args-injection
  Revisión: Codex (…)
  Refs: F2-T10
  ```

### F2-T11 · Comandos de proyectos, tableros y tareas
- [ ] Hecha
- **Hito:** 3.
- **Hace:** `project`, `folder`, `board list|show`, `task list|show|create|update|move|transfer|assign|unassign|done|tag|trash|restore` con clave o UUID; textos de terceros sin secuencias de control.
- **Tests primero:** `adv.token.read-scope-writes-cli`, `adv.cli.terminal-escapes`.
- **Commit:**
  ```
  feat(cli): ✨ comandos de proyectos, tableros y tareas por clave

  - Toda tarea se referencia por FOC-N o UUID.
  - Títulos de terceros impresos sin secuencias de control.

  Tests: adv.token.read-scope-writes-cli, adv.cli.terminal-escapes
  Revisión: Codex (…)
  Refs: F2-T11
  ```

### F2-T12 · Checklists y foco en el CLI
- [ ] Hecha
- **Hito:** 3.
- **Hace:** `checklist`, `pomodoro start|pause|resume|stop [--discard]|status|stats|settings`; `--wait` con cuenta atrás en Ink, campana y notificación del sistema con el módulo propio (`notify-send`, `osascript`, PowerShell).
- **Tests primero:** `adv.pomodoro.concurrent-start` (web y CLI a la vez), `adv.token.pomodoro-start-with-task-needs-read` (salida 4).
- **Commit:**
  ```
  feat(cli): ✨ gestionar checklists y sesiones de foco con aviso

  - pomodoro start --wait muestra la cuenta atrás y avisa al terminar.
  - Notificación propia por sistema operativo, sin binarios externos.

  Tests: adv.pomodoro.concurrent-start, adv.token.pomodoro-start-with-task-needs-read
  Revisión: Codex (…)
  Refs: F2-T12
  ```

### F2-T13 · Tablero en vivo en la terminal
- [ ] Hecha
- **Hito:** 3.
- **Hace:** `foco board watch` con Ink sobre el WebSocket autenticado por token, reconexión y salida con `q`.
- **Tests primero:** `ws.token-auth-first-message` (desde el binario), `adv.cli.terminal-escapes` (eventos en vivo).
- **Commit:**
  ```
  feat(cli): ✨ foco board watch con el tablero en vivo

  - Columnas dibujadas con Ink y redibujadas con cada evento.
  - Reconexión automática con puesta al día.

  Tests: ws.token-auth-first-message, adv.cli.terminal-escapes
  Revisión: Codex (…)
  Refs: F2-T13
  ```

### F2-T14 · Binarios AOT por sistema operativo
- [ ] Hecha
- **Hito:** 3.
- **Hace:** `bun run cli:build` y job de CI en matriz Linux, macOS y Windows con `bun build --compile --aot` (S1), adjuntando los binarios a cada release.
- **Tests primero:** `adv.cli.token-never-in-output` (contra cada binario compilado), `repo.no-secrets-in-history` (artefactos).
- **Commit:**
  ```
  ci(cli): 👷 compilar foco con AOT en Linux, macOS y Windows

  - Un job por sistema operativo, porque el AOT no compila para otro (S1).
  - Los binarios se adjuntan a cada release.

  Tests: adv.cli.token-never-in-output, repo.no-secrets-in-history
  Revisión: Codex (…)
  Refs: F2-T14
  ```

---

## Hito 4 · Servidor MCP y cierre

### F2-T15 · Servidor MCP y tools de lectura
- [ ] Hecha
- **Hito:** 4.
- **Hace:** `foco mcp` por stdio con `McpServer`, reutilizando la credencial del CLI; tools de lectura de [TRD §10](../TRD.md#10-cli-y-mcp) con contenido de personas delimitado; logs a stderr.
- **Tests primero:** `adv.mcp.prompt-injection-title`, `adv.mcp.prompt-injection-description`, `adv.mcp.unknown-tool`, `adv.mcp.invalid-json-stdio`, `adv.mcp.oversized-input`, `mcp.logs-to-stderr`.
- **Commit:**
  ```
  feat(mcp): ✨ servidor MCP por stdio con tools de lectura

  - Reutiliza la credencial del CLI y envía X-Foco-Client mcp con su etiqueta.
  - Títulos y descripciones delimitados como datos con delimitadores escapados.
  - stdout solo lleva JSON-RPC.

  Tests: adv.mcp.prompt-injection-title, adv.mcp.prompt-injection-description,
    adv.mcp.unknown-tool, adv.mcp.invalid-json-stdio, adv.mcp.oversized-input,
    mcp.logs-to-stderr
  Revisión: Codex (…)
  Refs: F2-T15
  ```

### F2-T16 · Tools de escritura y de foco
- [ ] Hecha
- **Hito:** 4.
- **Hace:** tools de escritura y de foco de F2, test que compara la lista de tools del servidor con la tabla del TRD.
- **Tests primero:** `mcp.scope.read-token-write-tools-error`, `adv.mcp.trash-not-destructive`, `adv.mcp.injection-roundtrip`, `mcp.tools-scope-table`.
- **Commit:**
  ```
  feat(mcp): ✨ tools de escritura y de foco con su scope

  - 26 tools en F2, idénticas a la tabla de TRD §10.
  - Sin tools de purga, archivo ni administración.

  Tests: mcp.scope.read-token-write-tools-error, adv.mcp.trash-not-destructive,
    adv.mcp.injection-roundtrip, mcp.tools-scope-table
  Revisión: Codex (…)
  Refs: F2-T16
  ```

### F2-T17 · Smoke del CLI y test del MCP real
- [ ] Hecha
- **Hito:** 4.
- **Hace:** `scripts/smoke-cli.sh` en CI contra una instancia efímera con el binario compilado (criterio 3) y test con el cliente del SDK de MCP contra `foco mcp` (criterio 2).
- **Tests primero:** `adv.cli.token-never-in-server-logs`.
- **Commit:**
  ```
  test(cli): ✅ smoke del binario y test del servidor MCP real en CI

  - Login, crear, mover y una sesión de foco sin navegador (criterio 3).
  - Cliente MCP lista, crea y mueve tareas por clave (criterio 2).
  - Los logs del servidor nunca contienen el token.

  Tests: adv.cli.token-never-in-server-logs
  Revisión: Codex (…)
  Refs: F2-T17
  ```

### F2-T18 · Documentación del CLI y demo
- [ ] Hecha
- **Hito:** 4.
- **Hace:** README con instalación de binarios, `claude mcp add foco -- foco mcp` y la grabación de demostración, revisada con gitleaks.
- **Tests primero:** `repo.no-secrets-in-history` (grabación incluida).
- **Commit:**
  ```
  docs(docs): 📝 instalación del CLI, conexión MCP y demo grabada

  - Pasos para instalar foco y conectarlo a Claude Code.
  - Grabación revisada con gitleaks: sin tokens visibles.

  Tests: repo.no-secrets-in-history
  Revisión: Codex (…)
  Refs: F2-T18
  ```

### F2-T19 · Cierre de la fase 2
- [ ] Hecha
- **Hito:** 4.
- **Hace:** catálogo de F0 a F2 en verde; criterios 2, 3 y 6 verificados; sesión de ataque manual con tokens filtrados y contenido hostil por MCP.
- **Tests primero:** los que salgan de la sesión manual.
- **Commit:**
  ```
  test(mcp): ✅ cerrar F2 con criterios 2, 3 y 6 y el ataque manual

  - Catálogo de F0 a F2 en verde.
  - Hallazgos con tokens filtrados y contenido hostil cubiertos por tests.

  Tests: catálogo F0-F2 completo + nuevos de la sesión manual
  Revisión: Codex (…)
  Refs: F2-T19
  ```
