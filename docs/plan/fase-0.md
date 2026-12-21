# Plan F0 · Fundaciones

> Objetivo ([PRD §8](../PRD.md#8-fases-de-entrega)): monorepo, entornos, Better Auth con registro limitado, workspaces, roles, invitaciones con grant en el núcleo, transferencia de propiedad, `can()`, eventos de dominio, tiempo real básico, despliegue y CI. Ciclo de cada tarea y reglas: [README del plan](./README.md).

| Hito | Tareas | Rama |
|---|---|---|
| 1 · Repositorio y entorno | T01–T04 | `fase-0/hito-1` |
| 2 · Núcleo: datos, eventos y permisos | T05–T08 | `fase-0/hito-2` |
| 3 · Identidad y workspaces | T09–T13 | `fase-0/hito-3` |
| 4 · Web y worker | T14–T18 | `fase-0/hito-4` |
| 5 · Despliegue y CI | T19–T23 | `fase-0/hito-5` |

---

## Hito 1 · Repositorio y entorno

### F0-T01 · Iniciar el repositorio con la especificación y el entorno
- [x] Hecha
- **Hito:** 1.
- **Hace:** primer commit con la documentación, `CONTEXT.md`, `AGENTS.md`, `CLAUDE.md`, `compose.dev.yml` y `docker/dev.Dockerfile`. El Dockerfile añade gitleaks; compose publica los puertos solo en `127.0.0.1` y añade el servicio `e2e` con la imagen de Playwright (perfil `e2e`). `.gitignore` con `.spikes/`, `.reviews/`, `node_modules/`, `.env*` salvo `.env.example`. Codex queda fuera del contenedor, en el equipo del autor, y revisa este mismo commit.
- **Tests primero:** `repo.no-secrets-in-history` (`scripts/check-secrets.sh`: gitleaks sobre índice, árbol e historial; sus escenarios en `scripts/check-secrets.test.sh`), `infra.dev-container-non-root` (`scripts/check-dev-container.sh`).
- **Commit:**
  ```
  chore(repo): 🎉 iniciar repositorio con especificación y entorno dev

  - Añade PRD, TRD, ESTANDARES, DESIGN-SYSTEM, FLUJO, TESTING-ADVERSARIAL y planes por fase.
  - Contenedor dev con Bun, Node y gitleaks; usuario node (uid 1000) y puertos solo locales.
  - Servicio e2e con la imagen de Playwright.
  - gitleaks con regla propia para tokens foco_pat_ y scripts de comprobación.

  Tests: repo.no-secrets-in-history, infra.dev-container-non-root
  Revisión: Codex (…)
  Refs: F0-T01
  ```

### F0-T02 · Monorepo con Bun, TypeScript, lint y formato
- [x] Hecha
- **Hito:** 1.
- **Hace:** `package.json` raíz con workspaces (`apps/*`, `packages/*`), paquetes vacíos con su `package.json` y `exports`, `tsconfig.base.json` estricto con `types` explícito ([ESTANDARES §2](../ESTANDARES.md#2-typescript)), `bunfig.toml` con `[lint]` y `[fmt]`, scripts `typecheck`, `test` (con `--timeout 30000`: `[test]` de bunfig no lo admite) y `dev`. Verifica la hipótesis H8 del TRD con un componente de prueba.
- **Tests primero:** `lint.a11y-violations-fail`, `i18n.no-literal-text-in-components` (fixtures en `scripts/fixtures/lint/` que deben fallar).
- **Commit:**
  ```
  chore(repo): 🔧 crear monorepo con Bun, TypeScript estricto y lint

  - Workspaces apps/* y packages/* con un solo bun.lock.
  - tsconfig base estricto con types explícitos (lo exige la versión de TypeScript del TRD, S3).
  - bunfig con reglas jsx-a11y, react, nextjs y jsx-no-literals; bun fmt con ancho 100.
  - Confirma H8: jsx-no-literals detecta texto literal en apps/web.

  Tests: lint.a11y-violations-fail, i18n.no-literal-text-in-components
  Revisión: Codex (…)
  Refs: F0-T02
  ```

### F0-T03 · Validación de mensajes de commit y hooks
- [x] Hecha
- **Hito:** 1.
- **Hace:** `scripts/check-commit-msg.ts` con las listas de tipos, ámbitos y gitmoji de [ESTANDARES §9](../ESTANDARES.md#9-commits-ramas-y-pull-requests) (ignorando U+FE0F), y comprobación de cuerpo, pies y `!`/💥/`BREAKING CHANGE`. `lefthook.yml` con `pre-commit` (lint, fmt, gitleaks sobre lo preparado), `commit-msg` y `pre-push`.
- **Tests primero:** `repo.commit-msg-rejects-invalid` (tabla de mensajes válidos e inválidos).
- **Commit:**
  ```
  chore(repo): 🔨 validar mensajes de commit y activar hooks de lefthook

  - check-commit-msg exige tipo, ámbito y gitmoji de ESTANDARES §9, cuerpo y pies.
  - Rechaza ! sin 💥 ni BREAKING CHANGE y cabeceras de más de 72 caracteres.
  - pre-commit con lint, formato y gitleaks; pre-push con typecheck y tests de core.

  Tests: repo.commit-msg-rejects-invalid
  Revisión: Codex (…)
  Refs: F0-T03
  ```

### F0-T04 · Variables de entorno y logs
- [x] Hecha
- **Hito:** 1.
- **Hace:** `core/src/env.ts`: esquema Zod de la [tabla del README](../../README.md#variables-de-entorno) con reglas por servicio y por entorno (`FOCO_ENV` según TRD D30; `RESEND_API_KEY` obligatoria en producción). `core/src/log.ts`: pino con `redact` de cookies, `Authorization`, contraseñas, tokens y cuerpos de comentarios. `.env.example` sin secretos reales.
- **Tests primero:** `env.missing-variable-fails-fast`, `logs.redact-secrets`.
- **Commit:**
  ```
  feat(core): 🦺 validar variables de entorno y redactar secretos en logs

  - Esquema Zod por servicio; si falta una variable, el proceso nombra cuál y no arranca.
  - pino con redact de cookies, Authorization, contraseñas, tokens y comentarios.
  - .env.example con valores de desarrollo que no requieren cuentas externas.

  Tests: env.missing-variable-fails-fast, logs.redact-secrets
  Revisión: Codex (…)
  Refs: F0-T04
  ```

---

## Hito 2 · Núcleo: datos, eventos y permisos

### F0-T05 · Esquema de identidad, workspaces y grants
- [ ] Hecha
- **Hito:** 2.
- **Hace:** esquema Drizzle de [TRD §5](../TRD.md#5-modelo-de-datos) para identidad y acceso: tablas de Better Auth (generadas con `npx auth` y extendidas), `user.handle` y `user.timezone`, `organization.key` y `next_task_number`, `member` con índice parcial de owner, `invitation.grant`, `grants`. Primera migración con drizzle-kit. Utilidad de tests con PGlite y el **mundo estándar** de [TESTING-ADVERSARIAL §2](../TESTING-ADVERSARIAL.md#2-capas-y-herramientas) (sin tareas todavía). Pendiente de F0-T04: `loadEnv("migrate")` no debe validar `FOCO_ENV`, que en la tabla del README es solo de web y worker.
- **Tests primero:** `auth.single-owner` (a nivel de índice), `auth.handle-unique-case-insensitive`.
- **Commit:**
  ```
  feat(db): 🗃️ esquema de identidad, workspaces, membresías y grants

  - Extiende user (handle, timezone) y organization (key, next_task_number).
  - Índice único parcial para un solo owner por workspace y tabla grants.
  - Migración inicial y mundo de pruebas sobre PGlite.

  Tests: auth.single-owner, auth.handle-unique-case-insensitive
  Revisión: Codex (…)
  Refs: F0-T05
  ```

### F0-T06 · Eventos de dominio y outbox
- [ ] Hecha
- **Hito:** 2.
- **Hace:** tablas `events` (con `seq`, `token_id` y `client_label`) y `event_outbox`; trigger que inserta en `event_outbox` y llama a `pg_notify('foco_events')` con solo el `seq` ([TRD §7](../TRD.md#7-eventos-de-dominio)); `core/src/events/emit.ts` y esquemas Zod de eventos; envoltorio `withTransaction` para casos de uso; test que recorre todos los casos de uso de escritura registrados y comprueba que emiten evento (ESTANDARES §1.2).
- **Tests primero:** `events.no-notify-on-rollback`, `events.notify-oversized-payload`.
- **Commit:**
  ```
  feat(core): ✨ eventos de dominio con outbox y NOTIFY tras el commit

  - Tabla events con seq, cliente de origen y etiqueta; trigger pg_notify.
  - El NOTIFY solo lleva el seq: los eventos grandes no rompen su límite de 8.000 bytes.
  - Test que obliga a cada caso de uso de escritura a emitir su evento.

  Tests: events.no-notify-on-rollback, events.notify-oversized-payload
  Revisión: Codex (…)
  Refs: F0-T06
  ```

### F0-T07 · Función de permisos `can()`
- [ ] Hecha
- **Hito:** 2.
- **Hace:** `core/src/auth/can.ts` con la unión `Action`, el `Actor` y el filtro por scopes de [TRD §6](../TRD.md#6-permisos); resolución del recurso desde la base; errores de dominio `NotFound`/`Forbidden`. Grants de proyecto y tarea ya evaluados (sin tareas reales: recursos de prueba).
- **Tests primero:** `can.owner-allows-everything`, `can.admin-cannot-delete-workspace`, `can.member-reads-and-writes-but-not-manages`, `can.member-sees-handles-not-emails`, `can.guest-without-grant-denied`, `can.no-membership-denied-even-with-grant`, `can.deleted-membership-revokes-immediately`, `can.property-no-action-without-membership`.
- **Commit:**
  ```
  feat(core): 🛂 función can() con roles, grants y scopes de token

  - Acciones y actores de TRD §6; la membresía se busca en el workspace del recurso.
  - Sin acceso lanza NotFound; Forbidden solo si el actor ya puede leer el recurso.
  - Propiedad con fast-check: ninguna acción sin membresía.

  Tests: can.owner-allows-everything, can.admin-cannot-delete-workspace,
    can.member-reads-and-writes-but-not-manages, can.member-sees-handles-not-emails,
    can.guest-without-grant-denied, can.no-membership-denied-even-with-grant,
    can.deleted-membership-revokes-immediately, can.property-no-action-without-membership
  Revisión: Codex (…)
  Refs: F0-T07
  ```

### F0-T08 · Errores de dominio y su traducción
- [ ] Hecha
- **Hito:** 2.
- **Hace:** errores tipados de [ESTANDARES §5](../ESTANDARES.md#5-errores-y-logs) en `core`; traductor a `TRPCError` en `packages/api` con mensajes en español sin detalles internos; el detalle va al log con `requestId`.
- **Tests primero:** `api.errors-no-internals`.
- **Commit:**
  ```
  feat(api): 🥅 traducir errores de dominio sin filtrar detalles internos

  - NotFound, Forbidden, Conflict, Invalid y RateLimited en core.
  - packages/api los convierte en TRPCError con mensaje en español.
  - SQL, trazas e ids internos solo van al log con requestId.

  Tests: api.errors-no-internals
  Revisión: Codex (…)
  Refs: F0-T08
  ```

---

## Hito 3 · Identidad y workspaces

### F0-T09 · Better Auth con registro limitado y rutas cerradas
- [ ] Hecha
- **Hito:** 3.
- **Hace:** `core/src/auth/better-auth.ts` con adaptador Drizzle, verificación de email obligatoria, política de contraseñas, limitador por IP y por email, hook de registro contra `FOCO_SIGNUP_EMAILS` o invitación pendiente, `organizationCreation` limitado, y `disabledPaths` calculado desde los endpoints del plugin dejando solo `set-active` ([TRD §9](../TRD.md#9-autenticación-por-cliente)). Verifica H1–H5 y H7 con tests; el resultado se anota en el TRD §16.
- **Tests primero:** `auth.organization-http-routes-closed`, `auth.organization-new-route-closed`, `auth.signup-not-in-allowlist`, `auth.sign-up-no-email-enumeration`, `auth.password-policy`, `auth.unverified-cannot-act`, `auth.rate-limit-sign-in`.
- **Commit:**
  ```
  feat(core): 🛂 configurar Better Auth con registro limitado

  - Solo FOCO_SIGNUP_EMAILS o invitaciones pendientes pueden registrarse.
  - disabledPaths calculado desde el plugin: una ruta nueva nace cerrada.
  - Límite por IP y por email en el inicio de sesión; verificación obligatoria.
  - Resultado de H1-H5 y H7 anotado en TRD §16.

  Tests: auth.organization-http-routes-closed, auth.organization-new-route-closed,
    auth.signup-not-in-allowlist, auth.sign-up-no-email-enumeration, auth.password-policy,
    auth.unverified-cannot-act, auth.rate-limit-sign-in
  Revisión: Codex (…)
  Refs: F0-T09
  ```

### F0-T10 · Emails de cuenta y buzón de desarrollo
- [ ] Hecha
- **Hito:** 3.
- **Hace:** `packages/email` con plantillas de verificación, recuperación de contraseña, invitación y transferencia de propiedad; envío por Resend o, fuera de producción, al buzón `/dev/buzon`; la decisión se toma al arrancar según el `FOCO_ENV` efectivo, no al construir: el mismo build sirve el buzón con `FOCO_ENV=test` y da 404 con `production`.
- **Tests primero:** `xss.email-templates-escape`; transporte elegido según `FOCO_ENV` (tests del paquete). La parte de `email.dev-mailbox-absent-in-production` que necesita la web (ruta 404 y arranque) va en T14.
- **Commit:**
  ```
  feat(email): ✨ enviar emails de cuenta y usar buzón local en desarrollo

  - Plantillas de verificación, recuperación, invitación y transferencia con contenido escapado.
  - Resend en producción; buzón /dev/buzon solo fuera de producción.

  Tests: xss.email-templates-escape
  Revisión: Codex (…)
  Refs: F0-T10
  ```

### F0-T11 · Casos de uso de workspace
- [ ] Hecha
- **Hito:** 3.
- **Hace:** casos de uso que escriben en las tablas de Better Auth en una transacción con su evento (TRD D21): crear (clave sugerida y validada, owner, solo lista permitida), renombrar, borrar (solo owner, confirmando la clave) y transferir la propiedad a un admin, todos con evento. Cambiar el workspace activo es estado de la sesión: va por `set-active` de Better Auth, sin evento (ESTANDARES §1.2).
- **Tests primero:** `auth.non-allowlisted-cannot-create-workspace`, `auth.single-owner` (transferencias concurrentes y caso de cero owners), `auth.transfer-only-to-admin`, `events.workspace-deleted-survives-cascade` (parte de datos; la de sockets, en T17).
- **Commit:**
  ```
  feat(core): 👔 crear, borrar y transferir workspaces desde casos de uso

  - Clave de 2 a 5 letras validada; el creador queda como owner.
  - Transferencia solo a un admin y en una transacción; el anterior pasa a admin.
  - Borrado solo por el owner con confirmación de la clave.

  Tests: auth.non-allowlisted-cannot-create-workspace, auth.single-owner,
    auth.transfer-only-to-admin, events.workspace-deleted-survives-cascade
  Revisión: Codex (…)
  Refs: F0-T11
  ```

### F0-T12 · Invitaciones, membresías y grants
- [ ] Hecha
- **Hito:** 3.
- **Hace:** invitar (rol o guest con grant), cancelar, reenviar con datos vigentes, aceptar en una sola transacción de `core` ([TRD §9](../TRD.md#9-autenticación-por-cliente), D21), quitar miembros (borra grants) y cambiar roles.
- **Tests primero:** `auth.forged-invitation-id`, `auth.invitation-accepted-by-other-email`, `auth.expired-invitation-rejected`, `auth.accept-invitation-idempotent`, `auth.accept-invitation-partial-failure-safe`, `auth.accept-invitation-adds-grants`, `auth.grant-json-tampering`, `auth.invite-resend-uses-current-data`, `auth.remove-member-deletes-grants`.
- **Commit:**
  ```
  feat(core): 🛂 aceptar invitaciones con grant en una sola transacción

  - Membresía, invitación aceptada, grant y evento en la misma transacción de core.
  - Sin auth.api.acceptInvitation: si algo falla no queda nada a medias.
  - Quitar a alguien borra sus grants; reenviar usa los datos vigentes.

  Tests: auth.forged-invitation-id, auth.invitation-accepted-by-other-email,
    auth.expired-invitation-rejected, auth.accept-invitation-idempotent,
    auth.accept-invitation-partial-failure-safe, auth.accept-invitation-adds-grants,
    auth.grant-json-tampering, auth.invite-resend-uses-current-data,
    auth.remove-member-deletes-grants
  Revisión: Codex (…)
  Refs: F0-T12
  ```

### F0-T13 · Router tRPC de cuenta, workspaces y personas
- [ ] Hecha
- **Hito:** 3.
- **Hace:** `packages/api` con contexto de sesión (actor `session`), procedimientos de workspace, personas e invitaciones que solo validan y llaman a `core`; lista de personas según rol (nombre, handle y avatar para member).
- **Tests primero:** `can.member-sees-handles-not-emails` (por API), `api.errors-no-internals` (casos nuevos).
- **Commit:**
  ```
  feat(api): ✨ router tRPC de workspaces, personas e invitaciones

  - Contexto con actor de sesión y workspace activo.
  - Procedimientos delgados: validan con Zod y llaman a casos de uso de core.
  - Un member recibe nombre, handle y avatar; nunca emails ni roles.

  Tests: can.member-sees-handles-not-emails, api.errors-no-internals
  Revisión: Codex (…)
  Refs: F0-T13
  ```

---

## Hito 4 · Web y worker

### F0-T14 · Web base: tokens, tema, textos y protección de rutas
- [ ] Hecha
- **Hito:** 4.
- **Hace:** `apps/web` con Next (App Router, standalone), `styles/tokens.css` desde [DESIGN-SYSTEM §2](../DESIGN-SYSTEM.md#2-color), fuentes con `next/font`, `next-themes`, `next-intl` con `es.json`, `proxy.ts` y la ruta de Better Auth. `scripts/check-contrast.ts` con los pares del sistema de diseño. Infraestructura de E2E: `playwright.config.ts` con `webServer` (build y `next start` con `FOCO_ENV=test`), script `test:e2e` que crea, migra y borra la base `foco_e2e_<aleatorio>`, y un primer E2E que lo ejercita. Pendiente de la revisión de F0-T01: con `FOCO_ENV=test` el envío va siempre al buzón local aunque haya `RESEND_API_KEY` (el servicio `e2e` monta el clon y su `.env`), y la imagen `e2e` lleva el mismo Node mayor que la web (26) en vez del que trae Playwright. Pendiente de F0-T02 (H8 solo en parte): un test que recorre los componentes de `apps/web` y falla con texto visible que no sale de `messages/es.json`, también si está en una variable.
- **Tests primero:** `auth.protected-route-redirects`, `a11y.contrast-tokens`, `i18n.no-literal-text-in-components`, `email.dev-mailbox-absent-in-production` (build de producción: `/dev/buzon` da 404 y sin `RESEND_API_KEY` no arranca).
- **Commit:**
  ```
  feat(web): 💄 crear base web con tokens, temas y textos en español

  - Variables CSS del sistema de diseño y verificación de contraste en CI.
  - next-intl con es.json; ningún texto literal en componentes.
  - proxy.ts redirige a /entrar?volver= sin sesión.
  - E2E listos: Playwright arranca la web con FOCO_ENV=test sobre una base efímera.

  Tests: auth.protected-route-redirects, a11y.contrast-tokens,
    i18n.no-literal-text-in-components, email.dev-mailbox-absent-in-production
  Revisión: Codex (…)
  Refs: F0-T14
  ```

### F0-T15 · Pantallas de cuenta
- [ ] Hecha
- **Hito:** 4.
- **Hace:** `/registro`, `/entrar`, `/verificar`, `/recuperar` según [FLUJO §1](../FLUJO.md#1-registro-y-verificación), con handle validado en vivo y zona horaria detectada.
- **Tests primero:** `auth.sign-up-no-email-enumeration` (E2E), `auth.signup-not-in-allowlist` (E2E), `auth.password-reset-flow` (E2E), `a11y.axe-pages` (pantallas de cuenta).
- **Commit:**
  ```
  feat(web): ✨ registro, inicio de sesión, verificación y recuperación

  - Formularios con react-hook-form y esquemas de core; inputs a 16 px.
  - Handle validado mientras se escribe; zona horaria detectada del navegador.
  - Mensajes neutros que no revelan si un email existe.

  Tests: auth.sign-up-no-email-enumeration, auth.signup-not-in-allowlist,
    auth.password-reset-flow, a11y.axe-pages
  Revisión: Codex (…)
  Refs: F0-T15
  ```

### F0-T16 · Pantallas de workspace, personas e invitación
- [ ] Hecha
- **Hito:** 4.
- **Hace:** `/w/nuevo`, `/w/<slug>/ajustes/{general,personas,propiedad}` e `/invitacion/<id>` según [FLUJO §2–§5](../FLUJO.md#2-crear-workspace), con la vista reducida para member; y las versiones mínimas de `/me` y `/compartido` (ver el mapa de rutas de FLUJO) como destino tras crear un workspace o aceptar una invitación, comprobado en los E2E de esta tarea.
- **Tests primero:** `can.member-sees-handles-not-emails` (E2E), `auth.invitation-accepted-by-other-email` (E2E), `a11y.axe-pages`.
- **Commit:**
  ```
  feat(web): ✨ crear workspace, gestionar personas y aceptar invitaciones

  - Ajustes general, personas y propiedad con borrado y transferencia confirmados.
  - Un member ve nombre, handle y avatar, sin acciones.
  - Aceptar invitación con email fijado y cuenta nueva o existente.

  Tests: can.member-sees-handles-not-emails, auth.invitation-accepted-by-other-email,
    a11y.axe-pages
  Revisión: Codex (…)
  Refs: F0-T16
  ```

### F0-T17 · Worker con WebSocket, listener y canales básicos
- [ ] Hecha
- **Hito:** 4.
- **Hace:** `apps/worker` con `Bun.serve` en `WS_PATH` (en desarrollo, la web conecta a `WS_PUBLIC_URL=ws://localhost:3001/ws`; en producción, al mismo origen), y un segundo `webServer` en la configuración de Playwright que arranca el worker sobre la misma base efímera de los E2E, autenticación por cookie con `Origin`, listener `LISTEN foco_events` que despierta al consumidor del outbox ([TRD §7](../TRD.md#7-eventos-de-dominio), punto 5: único camino de entrega, con barrido al arrancar, al reconectar y cada 30 s), protocolo de [TRD §8](../TRD.md#8-tiempo-real) con canales `ws:` y `user:` autorizados por casos de uso de `core`, cierre 4001 al revocar sesiones. Pendiente de F0-T04: con `WS_PATH=//` la comprobación de ruta canónica lanza `new URL` fuera de Zod (guardar el parse para que `loadEnvOrExit` nombre la variable); y `log.ts` debe ocultar también cabeceras `Cookie:` y `Set-Cookie:` escritas dentro de un mensaje o de un error, con su caso en `logs.redact-secrets`.
- **Tests primero:** `ws.cross-origin-upgrade-rejected`, `ws.upgrade-on-wrong-path-rejected`, `ws.cookie-stolen-but-session-revoked`, `auth.session-revoked-closes-ws`, `ws.user-channel-not-spoofable`, `ws.guest-cannot-sub-workspace-channel`, `events.workspace-deleted-survives-cascade` (sockets), `events.missed-notify-recovered` (parte de entrega por socket), `realtime.oversized-event-delivered`.
- **Commit:**
  ```
  feat(worker): ✨ servir websocket con sesión y canales ws y user

  - Bun.serve en WS_PATH con Origin comprobado y cookie de Better Auth.
  - El consumidor de event_outbox entrega cada evento solo a los canales que lo contienen;
    LISTEN foco_events solo lo despierta.
  - Suscripción autorizada por core; un guest nunca entra al canal ws.

  Tests: ws.cross-origin-upgrade-rejected, ws.upgrade-on-wrong-path-rejected,
    ws.cookie-stolen-but-session-revoked, auth.session-revoked-closes-ws,
    ws.user-channel-not-spoofable, ws.guest-cannot-sub-workspace-channel,
    events.workspace-deleted-survives-cascade, events.missed-notify-recovered,
    realtime.oversized-event-delivered
  Revisión: Codex (…)
  Refs: F0-T17
  ```

### F0-T18 · Jobs con pg-boss y salud
- [ ] Hecha
- **Hito:** 4.
- **Hace:** pg-boss en el worker (sondeo de 1 s); el consumidor del outbox de T17 pasa a encolar `event.process` en la misma transacción en que borra la fila ([TRD §7](../TRD.md#7-eventos-de-dominio), punto 5), `/health` en el worker y `/api/health` (agregado y `?scope=self`) en la web ([TRD §13](../TRD.md#13-despliegue)).
- **Tests primero:** `health.503-when-db-down`, `health.503-when-worker-down`, `events.missed-notify-recovered` (contra el Postgres de compose, D29).
- **Commit:**
  ```
  feat(worker): 🩺 jobs con pg-boss, barrido del outbox y salud

  - pg-boss con sondeo de 1 s.
  - El consumidor del outbox encola event.process una sola vez por evento.
  - /health en el worker; /api/health agrega web, base y worker.
  - scope=self evita que una caída del worker reinicie la web.

  Tests: health.503-when-db-down, health.503-when-worker-down,
    events.missed-notify-recovered
  Revisión: Codex (…)
  Refs: F0-T18
  ```

---

## Hito 5 · Despliegue y CI

### F0-T19 · Imágenes de producción y compose de Coolify
- [ ] Hecha
- **Hito:** 5.
- **Hace:** `docker/web.Dockerfile` (build con Bun, ejecución en Node standalone), `docker/worker.Dockerfile`, `compose.coolify.yml` con `migrate`, `web` y `worker`, límites de memoria y volumen `attachments`. Verifica H10 en un Coolify real o deja la verificación como tarea del autor si no hay acceso.
- **Tests primero:** `infra.images-non-root`, `env.missing-variable-fails-fast` (contra las imágenes).
- **Commit:**
  ```
  build(infra): 📦️ imágenes de web y worker y compose para Coolify

  - Web construida con Bun y ejecutada en Node standalone; worker en Bun.
  - Servicio migrate de un solo uso antes de web y worker.
  - Usuario sin privilegios y límites de memoria en cada servicio.

  Tests: infra.images-non-root, env.missing-variable-fails-fast
  Revisión: Codex (…)
  Refs: F0-T19
  ```

### F0-T20 · Integración continua
- [ ] Hecha
- **Hito:** 5.
- **Hace:** workflow de GitHub Actions: formato, lint, typecheck, tests, E2E, `scripts/check-secrets.sh` con clon completo (`fetch-depth: 0`), los tests de los scripts (`scripts/*.test.sh`) y validación de todos los mensajes de commit del PR. Pendiente de la revisión de F0-T01: `scripts/check-secrets.sh` guarda la ruta absoluta de su carpeta temporal (un `TMPDIR` relativo lo rompe al cambiar de directorio), con su escenario en el `.test.sh`. Pendiente de F0-T03: `check-commit-msg.ts` quita solo comentarios con `#`; debe respetar `core.commentChar` si alguien lo configura.
- **Tests primero:** `ci.blocks-on-failure` (rama de prueba con un fallo de cada tipo).
- **Commit:**
  ```
  ci(ci): 👷 comprobar formato, lint, tipos, tests, secretos y commits

  - Un job por comprobación; la fusión exige todas en verde.
  - Valida el mensaje de cada commit del PR con check-commit-msg.

  Tests: ci.blocks-on-failure
  Revisión: Codex (…)
  Refs: F0-T20
  ```

### F0-T21 · Semilla de desarrollo
- [ ] Hecha
- **Hito:** 5.
- **Hace:** `bun run db:seed` con cuenta demo verificada y workspace `FOC`; se niega en producción.
- **Tests primero:** `seed.refuses-production`.
- **Commit:**
  ```
  chore(db): 🌱 semilla de desarrollo con cuenta demo y workspace FOC

  - Crea una cuenta verificada en la lista permitida y su workspace.
  - Se niega a ejecutarse con NODE_ENV=production o contra producción.

  Tests: seed.refuses-production
  Revisión: Codex (…)
  Refs: F0-T21
  ```

### F0-T22 · Despliegue, copias y restauración
- [ ] Hecha
- **Hito:** 5.
- **Hace:** despliegue en Coolify siguiendo el [README](../../README.md#despliegue-en-coolify), copias diarias de base y adjuntos, `scripts/restore.sh` (`pg_dump` y `pg_restore` de la imagen `postgres` de la misma versión que el servidor, no el cliente de `dev`), y el README actualizado con lo que se haya aprendido. Requiere VPS, dominio y cuenta de Resend del autor; sin ellos, la tarea queda preparada y marcada como pendiente del autor.
- **Tests primero:** `ops.restore-roundtrip`.
- **Commit:**
  ```
  ci(infra): 🚀 desplegar en Coolify con copias diarias y restauración

  - Despliegue automático desde main con migrate, web y worker.
  - Copia diaria de base y adjuntos con retención de 7 días.
  - restore.sh probado de ida y vuelta.

  Tests: ops.restore-roundtrip
  Revisión: Codex (…)
  Refs: F0-T22
  ```

### F0-T23 · Cierre de la fase 0
- [ ] Hecha
- **Hito:** 5.
- **Hace:** todos los tests con F0 en verde; sesión de ataque manual con los atacantes de [TESTING-ADVERSARIAL §3](../TESTING-ADVERSARIAL.md#3-atacantes) sobre lo construido; hallazgos añadidos como tests; hipótesis H1–H7 y H10 resueltas en el TRD.
- **Tests primero:** los que salgan de la sesión manual (cada uno, rojo y luego verde).
- **Commit:**
  ```
  test(core): ✅ cerrar F0 con la batería adversarial y el ataque manual

  - Todos los tests de fase F0 en verde.
  - Hallazgos de la sesión manual añadidos al catálogo y cubiertos.
  - Hipótesis de F0 resueltas en TRD §16.

  Tests: catálogo F0 completo + nuevos de la sesión manual
  Revisión: Codex (…)
  Refs: F0-T23
  ```
