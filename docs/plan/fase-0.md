---
scope: fase-0
tipo: plan-de-implementacion
prd: docs/PRD.md
---

# Plan F0 — Fundaciones

**Fase:** F0 · **Hitos:** 5 · **Estado:** hecha salvo F0-T22 (despliegue en Coolify, con las cuentas del autor) · **Última actualización:** 2026-12-24
**Fuente normativa:** [PRD](../PRD.md) [§4 Fases](../PRD.md#4-fases-de-entrega), [§5 Modelo de acceso](../PRD.md#5-modelo-de-acceso), [§6 Cuentas, workspaces y acceso](../PRD.md#6-cuentas-workspaces-y-acceso), [§9 Tiempo real](../PRD.md#9-tiempo-real) (base), [§18 Requisitos no funcionales](../PRD.md#18-requisitos-no-funcionales)
**Documentos vinculantes:** [AGENTS](../../AGENTS.md), [TRD](../TRD.md) §2–§9, §13–§16, [ESTANDARES](../ESTANDARES.md), [FLUJO](../FLUJO.md) §1–§5, [DESIGN-SYSTEM](../DESIGN-SYSTEM.md), [TESTING-ADVERSARIAL](../TESTING-ADVERSARIAL.md) §4.1–§4.3, §4.7, §4.12 y §4.13

> Plan de ejecución, no fuente normativa. Si contradice el PRD, gana el PRD; en lo técnico, el TRD. Ciclo de cada tarea y reglas: [README del plan](./README.md).

---

## §0. Cómo se usa

- Los hitos van en orden; dentro de cada uno, las tareas también. Cada tarea es un commit tras la revisión de Codex ([ciclo](./README.md#ciclo-de-una-tarea)).
- Cada hito se trabaja en `fase-0/hito-M`, creada desde `develop`; al cerrarlo se fusiona a `develop` y se borra. Al cerrar la fase, `develop` pasa a `main`.
- La cabecera de commit de cada tarea es la propuesta; el cuerpo se escribe al commitear con lo que de verdad se hizo.
- Las tareas de arranque (F0-T01 a F0-T03) crean las herramientas que el ciclo exige después: cada una ejecuta solo lo que ya existe.
- Lo que no pueda hacerse como está escrito se anota en §9 antes de hacerlo distinto.

## §1. Prerrequisitos

- [x] Docker Engine 28 o superior en el equipo del autor ([README](../../README.md#desarrollo-local)).
- [x] Codex CLI con sesión iniciada en WSL ([preparación](./README.md#preparación-una-vez-en-f0-t01)).
- [x] Identidad de git copiada al clon.
- [ ] VPS con Coolify, dominio y cuenta de Resend del autor (solo para F0-T22).

## §2. Decisiones ya cerradas que el plan aplica

| Decisión | Referencia |
|---|---|
| Registro limitado a la lista permitida; una invitación caducada no habilita el registro | [DP-01, DP-13](../PRD.md#23-decisiones-de-producto); [TRD D24](../TRD.md#15-decisiones) |
| Un solo owner, cambia de manos solo por transferencia a un admin | DP-11; TRD D20 |
| Un member ve nombre, handle y avatar, no emails ni roles | DP-06 |
| Los grants de un guest se suman | DP-12 |
| `/me` y "Compartido conmigo" en versión mínima | DP-14 |
| Solo Postgres: datos, identidad, cola, cron y pub/sub | TRD D1 |
| Next estándar más worker separado; Bun en herramientas y worker, Node para la web | TRD D2, D3 |
| Better Auth con `organization`; rutas HTTP de organización cerradas salvo `set-active`; mutaciones de identidad como casos de uso de `core` | TRD D4, D5, D21 |
| Drizzle con `pg`; tRPC como única API | TRD D6, D7 |
| Outbox en `events` + `event_outbox` + trigger + `LISTEN/NOTIFY` + pg-boss | TRD D8 |
| Membresía con un rol más grants solo para guests | TRD D9 |
| UUID v7 interno y clave pública por workspace | TRD D11 |
| `bun lint` y `bun fmt`; `bun test` con PGlite y Postgres real con base efímera por archivo | TRD D16, D17, D29 |
| Salud separada de web y worker; límite de tasa en memoria por proceso | TRD D18, D19 |
| Producción en Postgres 19 | TRD D22 |
| `FOCO_ENV` separa el entorno de Foco de `NODE_ENV` | TRD D30 |

## §3. Hitos

| Hito | Tareas | Rama | Estado |
|---|---|---|---|
| 1 · Repositorio y entorno | T01–T04b | `fase-0/hito-1` | Hecho |
| 2 · Núcleo: datos, eventos y permisos | T05–T08 | `fase-0/hito-2` | Hecho |
| 3 · Identidad y workspaces | T09–T13 | `fase-0/hito-3` | Hecho |
| 4 · Web y worker | T14–T18 | `fase-0/hito-4` | Hecho |
| 5 · Despliegue y CI | T19–T23 | `fase-0/hito-5` | Falta F0-T22 |

### Hito 1 · Repositorio y entorno

**Objetivo:** un repositorio con la especificación, el contenedor de desarrollo, el monorepo estricto, los mensajes de commit validados y la configuración de los servicios validada y sin secretos en los logs.

#### F0-T01 · Iniciar el repositorio con la especificación y el entorno
- [x] Hecha
- **Hace:** primer commit con la documentación, `CONTEXT.md`, `AGENTS.md`, `CLAUDE.md`, `compose.dev.yml` y `docker/dev.Dockerfile`. El Dockerfile añade gitleaks; compose publica los puertos solo en `127.0.0.1` y añade el servicio `e2e` con la imagen de Playwright (perfil `e2e`). `.gitignore` con `.spikes/`, `.reviews/`, `node_modules/`, `.env*` salvo `.env.example`. Codex queda fuera del contenedor, en el equipo del autor, y revisa este mismo commit.
- **Tests primero:** `repo.no-secrets-in-history` (`scripts/check-secrets.sh`: gitleaks sobre índice, árbol e historial; sus escenarios en `scripts/check-secrets.test.sh`), `infra.dev-container-non-root` (`scripts/check-dev-container.sh`).
- **Commit:** `chore(repo): 🎉 iniciar repositorio con especificación y entorno dev`

#### F0-T02 · Monorepo con Bun, TypeScript, lint y formato
- [x] Hecha
- **Hace:** `package.json` raíz con workspaces (`apps/*`, `packages/*`), paquetes vacíos con su `package.json` y `exports`, `tsconfig.base.json` estricto con `types` explícito ([ESTANDARES §2](../ESTANDARES.md#2-typescript)), `bunfig.toml` con `[lint]` y `[fmt]`, scripts `typecheck`, `test` (con `--timeout 30000`: `[test]` de bunfig no lo admite) y `dev`. Verifica la hipótesis H8 del TRD con un componente de prueba.
- **Tests primero:** `lint.a11y-violations-fail`, `i18n.no-literal-text-in-components` (fixtures en `scripts/fixtures/lint/` que deben fallar).
- **Commit:** `chore(repo): 🔧 crear monorepo con Bun, TypeScript estricto y lint`

#### F0-T03 · Validación de mensajes de commit y hooks
- [x] Hecha
- **Hace:** `scripts/check-commit-msg.ts` con las listas de tipos, ámbitos y gitmoji de [ESTANDARES §9](../ESTANDARES.md#9-commits-ramas-y-pull-requests) (ignorando U+FE0F), y comprobación de cuerpo, pies y `!`/💥/`BREAKING CHANGE`. `lefthook.yml` con `pre-commit` (lint, fmt, gitleaks sobre lo preparado), `commit-msg` y `pre-push`.
- **Tests primero:** `repo.commit-msg-rejects-invalid` (tabla de mensajes válidos e inválidos).
- **Commit:** `chore(repo): 🔨 validar mensajes de commit y activar hooks de lefthook`

#### F0-T04 · Variables de entorno y logs
- [x] Hecha
- **Hace:** `core/src/env.ts`: esquema Zod de la [tabla del README](../../README.md#variables-de-entorno) con reglas por servicio y por entorno (`FOCO_ENV` según TRD D30; `RESEND_API_KEY` obligatoria en producción). `core/src/log.ts`: pino con `redact` de cookies, `Authorization`, contraseñas, tokens y cuerpos de comentarios. `.env.example` sin secretos reales.
- **Tests primero:** `env.missing-variable-fails-fast`, `logs.redact-secrets`.
- **Commit:** `feat(core): 🦺 validar variables de entorno y redactar secretos en logs`

#### F0-T04b · PRD y planes con formato normativo y ramas main y develop
- [x] Hecha
- **Hace:** reescribe el [PRD](../PRD.md) como documento normativo (objetivos `O-xx` con métrica, reglas por área con su fase, criterios de aceptación, checklist de salida y decisiones `DP-xx`) y los cinco planes con el formato de [README del plan](./README.md#formato-de-un-plan) (prerrequisitos, decisiones, hitos con «Listo cuando», hallazgos, checklist, revisión de seguridad y desvíos); cabecera de commit en lugar del mensaje completo. Añade la vista de papelera mínima a F1 (DP-18, F1-T18b y `trash.view-lists-only-readable`). Fija las ramas `main` y `develop` ([ESTANDARES §9](../ESTANDARES.md#ramas-y-pull-requests)) y el criterio de corte de Codex (sin P0 ni P1). `check-commit-msg` acepta tareas partidas (`F0-T04b`) en `Refs`.
- **Tests primero:** `repo.commit-msg-rejects-invalid` (casos de `Refs` con letra).
- **Commit:** `docs(docs): 📝 dar formato normativo al PRD y a los planes`

**Listo cuando:** F0-T01 a F0-T04b marcadas; en el contenedor pasan `bun fmt --check`, `bun lint`, `bun run typecheck`, `bun run test`, `scripts/check-secrets.sh` y `scripts/check-secrets.test.sh`; los hooks de lefthook rechazan un mensaje inválido y un secreto en el índice. Cumplido esto, la rama se fusiona a `develop` y se borra ([cierre](./README.md#cierre-de-un-hito-y-de-una-fase)).

### Hito 2 · Núcleo: datos, eventos y permisos

**Objetivo:** el esquema de identidad y acceso, los eventos de dominio con outbox, `can()` y los errores de dominio, probados en `core` sin web ni worker.

#### F0-T05 · Esquema de identidad, workspaces y grants
- [x] Hecha
- **Hace:** esquema Drizzle de [TRD §5](../TRD.md#5-modelo-de-datos) para identidad y acceso: tablas de Better Auth (generadas con `npx auth` y extendidas), `user.handle` y `user.timezone`, `organization.key` y `next_task_number`, `member` con índice parcial de owner, `invitation.grant`, `grants`. Primera migración con drizzle-kit. Utilidad de tests con PGlite y el **mundo estándar** de [TESTING-ADVERSARIAL §2](../TESTING-ADVERSARIAL.md#2-capas-y-herramientas) (sin tareas todavía). Al terminar: extiende user (handle, timezone) y organization (key, next_task_number); índice único parcial para un solo owner por workspace y tabla grants; migración inicial y mundo de pruebas sobre PGlite.
- **Tests primero:** `auth.single-owner` (a nivel de índice), `auth.handle-unique-case-insensitive`.
- **Commit:** `feat(db): 🗃️ esquema de identidad, workspaces, membresías y grants`

#### F0-T06 · Eventos de dominio y outbox
- [x] Hecha
- **Hace:** tablas `events` (con `seq`, `token_id` y `client_label`) y `event_outbox`; trigger que inserta en `event_outbox` y llama a `pg_notify('foco_events')` con solo el `seq` ([TRD §7](../TRD.md#7-eventos-de-dominio)); `core/src/events/emit.ts` y esquemas Zod de eventos; envoltorio `withTransaction` para casos de uso; test que recorre todos los casos de uso de escritura registrados y comprueba que emiten evento (ESTANDARES §1.2). Al terminar: tabla events con seq, cliente de origen y etiqueta; trigger pg_notify; el NOTIFY solo lleva el seq: los eventos grandes no rompen su límite de 8.000 bytes; test que obliga a cada caso de uso de escritura a emitir su evento.
- **Tests primero:** `events.no-notify-on-rollback`, `events.notify-oversized-payload`.
- **Commit:** `feat(core): ✨ eventos de dominio con outbox y NOTIFY tras el commit`

#### F0-T07 · Función de permisos `can()`
- [x] Hecha
- **Hace:** `core/src/auth/can.ts` con la unión `Action`, el `Actor` y el filtro por scopes de [TRD §6](../TRD.md#6-permisos); resolución del recurso desde la base; errores de dominio `NotFound`/`Forbidden`. Grants de proyecto y tarea ya evaluados (sin tareas reales: recursos de prueba). Al terminar: acciones y actores de TRD §6; la membresía se busca en el workspace del recurso; sin acceso lanza NotFound; Forbidden solo si el actor ya puede leer el recurso; propiedad con fast-check: ninguna acción sin membresía.
- **Tests primero:** `can.owner-allows-everything`, `can.admin-cannot-delete-workspace`, `can.member-reads-and-writes-but-not-manages`, `can.member-sees-handles-not-emails`, `can.guest-without-grant-denied`, `can.no-membership-denied-even-with-grant`, `can.deleted-membership-revokes-immediately`, `can.property-no-action-without-membership`.
- **Commit:** `feat(core): 🛂 función can() con roles, grants y scopes de token`

#### F0-T08 · Errores de dominio y su traducción
- [x] Hecha
- **Hace:** errores tipados de [ESTANDARES §5](../ESTANDARES.md#5-errores-y-logs) en `core`; traductor a `TRPCError` en `packages/api` con mensajes en español sin detalles internos; el detalle va al log con `requestId`. Al terminar: NotFound, Forbidden, Conflict, Invalid y RateLimited en core.
- **Tests primero:** `api.errors-no-internals`.
- **Commit:** `feat(api): 🥅 traducir errores de dominio sin filtrar detalles internos`

**Listo cuando:** la migración inicial se aplica desde cero en PGlite; un test obliga a cada caso de uso de escritura a emitir su evento; la propiedad `can.property-no-action-without-membership` y `events.no-notify-on-rollback` en verde; `api.errors-no-internals` comprueba que ningún detalle interno sale de la API.

### Hito 3 · Identidad y workspaces

**Objetivo:** Better Auth con registro limitado y rutas cerradas, los emails de cuenta y los casos de uso de workspace, personas e invitaciones con grant, expuestos por tRPC.

#### F0-T09 · Better Auth con registro limitado y rutas cerradas
- [x] Hecha
- **Hace:** `core/src/auth/better-auth.ts` con adaptador Drizzle, verificación de email obligatoria, política de contraseñas, limitador por IP y por email, hook de registro contra `FOCO_SIGNUP_EMAILS` o invitación pendiente, `organizationCreation` limitado, y `disabledPaths` calculado desde los endpoints del plugin dejando solo `set-active` ([TRD §9](../TRD.md#9-autenticación-por-cliente)). Verifica H1–H5 y H7 con tests; el resultado se anota en el TRD §16. Al terminar: solo FOCO_SIGNUP_EMAILS o invitaciones pendientes pueden registrarse; límite por IP y por email en el inicio de sesión; verificación obligatoria; resultado de H1-H5 y H7 anotado en TRD §16.
- **Tests primero:** `auth.organization-http-routes-closed`, `auth.organization-new-route-closed`, `auth.signup-not-in-allowlist`, `auth.sign-up-no-email-enumeration`, `auth.signup-password-needs-mailbox`, `auth.verify-email-same-origin`, `auth.password-change-closes-sessions`, `auth.password-policy`, `auth.unverified-cannot-act`, `auth.rate-limit-sign-in`.
- **Commit:** `feat(core): 🛂 configurar Better Auth con registro limitado`

#### F0-T10 · Emails de cuenta y buzón de desarrollo
- [x] Hecha
- **Hace:** `packages/email` con plantillas de verificación, recuperación de contraseña, invitación y transferencia de propiedad; envío por Resend o, fuera de producción, al buzón `/dev/buzon`; la decisión se toma al arrancar según el `FOCO_ENV` efectivo, no al construir: el mismo build sirve el buzón con `FOCO_ENV=test` y da 404 con `production`.
- **Tests primero:** `xss.email-templates-escape`; transporte elegido según `FOCO_ENV` (tests del paquete). La parte de `email.dev-mailbox-absent-in-production` que necesita la web (ruta 404 y arranque) va en T14.
- **Commit:** `feat(email): ✨ enviar emails de cuenta y usar buzón local en desarrollo`

#### F0-T11 · Casos de uso de workspace
- [x] Hecha
- **Hace:** casos de uso que escriben en las tablas de Better Auth en una transacción con su evento (TRD D21): crear (clave sugerida y validada, owner, solo lista permitida), renombrar, borrar (solo owner, confirmando la clave) y transferir la propiedad a un admin, todos con evento. Cambiar el workspace activo es estado de la sesión: va por `set-active` de Better Auth, sin evento (ESTANDARES §1.2). Al terminar: clave de 2 a 5 letras validada; el creador queda como owner; transferencia solo a un admin y en una transacción; el anterior pasa a admin; borrado solo por el owner con confirmación de la clave.
- **Tests primero:** `auth.non-allowlisted-cannot-create-workspace`, `auth.single-owner` (transferencias concurrentes y caso de cero owners), `auth.transfer-only-to-admin`, `events.workspace-deleted-survives-cascade` (parte de datos; la de sockets, en T17).
- **Commit:** `feat(core): 👔 crear, borrar y transferir workspaces desde casos de uso`

#### F0-T12 · Invitaciones, membresías y grants
- [x] Hecha
- **Hace:** invitar (rol o guest con grant), cancelar, reenviar con datos vigentes, aceptar en una sola transacción de `core` ([TRD §9](../TRD.md#9-autenticación-por-cliente), D21), quitar miembros (borra grants) y cambiar roles. Al terminar: membresía, invitación aceptada, grant y evento en la misma transacción de core; sin auth.api.acceptInvitation: si algo falla no queda nada a medias.
- **Tests primero:** `auth.forged-invitation-id`, `auth.invitation-accepted-by-other-email`, `auth.expired-invitation-rejected`, `auth.accept-invitation-idempotent`, `auth.accept-invitation-partial-failure-safe`, `auth.accept-invitation-adds-grants`, `auth.grant-json-tampering`, `auth.invite-resend-uses-current-data`, `auth.remove-member-deletes-grants`.
- **Commit:** `feat(core): 🛂 aceptar invitaciones con grant en una sola transacción`

#### F0-T13 · Router tRPC de cuenta, workspaces y personas
- [x] Hecha
- **Hace:** `packages/api` con contexto de sesión (actor `session`), procedimientos de workspace, personas e invitaciones que solo validan y llaman a `core`; lista de personas según rol (nombre, handle y avatar para member). Al terminar: un member recibe nombre, handle y avatar; nunca emails ni roles.
- **Tests primero:** `can.member-sees-handles-not-emails` (por API), `api.errors-no-internals` (casos nuevos).
- **Commit:** `feat(api): ✨ router tRPC de workspaces, personas e invitaciones`

**Listo cuando:** H1–H5 y H7 resueltas en [TRD §16](../TRD.md#16-hipótesis-por-verificar); los tests de F0 de [TESTING-ADVERSARIAL §4.1 y §4.2](../TESTING-ADVERSARIAL.md#41-autenticación-e-invitaciones) en verde contra la API; aceptar una invitación no deja nada a medias (`auth.accept-invitation-partial-failure-safe`).

### Hito 4 · Web y worker

**Objetivo:** la web con sus pantallas de cuenta, workspace y personas, y el worker con WebSocket, consumidor del outbox, jobs y salud separada.

#### F0-T14 · Web base: tokens, tema, textos y protección de rutas
- [x] Hecha
- **Hace:** `apps/web` con Next (App Router, standalone), `styles/tokens.css` desde [DESIGN-SYSTEM §2](../DESIGN-SYSTEM.md#2-color), fuentes con `next/font`, `next-themes`, `next-intl` con `es.json`, `proxy.ts`, la ruta de Better Auth y la de tRPC. `scripts/check-contrast.ts` con los pares del sistema de diseño. Al terminar: variables CSS del sistema de diseño y verificación de contraste (`bun run check-contrast`, que CI ejecutará desde F0-T20); next-intl con es.json; ningún texto literal en JSX; proxy.ts redirige a /entrar?volver= sin sesión; `bun run build` produce el servidor standalone.
- **Tests primero:** `auth.protected-route-redirects` (el proxy, con peticiones construidas), `a11y.contrast-tokens`.
- **Commit:** `feat(web): 💄 crear base web con tokens, temas y textos en español`

#### F0-T14b · E2E sobre el build de producción y buzón de desarrollo
- [x] Hecha
- **Hace:** infraestructura de E2E: `playwright.config.ts` con `webServer` (build y `next start` con `FOCO_ENV=test`), script `test:e2e` que crea, migra y borra la base `foco_e2e_<aleatorio>`, y un primer E2E que lo ejercita. Página `/dev/buzon` fuera de producción y `/verificar` con su botón. Al terminar: E2E listos: Playwright arranca la web con FOCO_ENV=test sobre una base efímera; ningún texto visible que no salga de `es.json`, tampoco por variables; `/dev/buzon` no existe en producción.
- **Tests primero:** `auth.protected-route-redirects` (E2E), `i18n.no-literal-text-in-components` (texto visible de las páginas contra `es.json`), `email.dev-mailbox-absent-in-production` (build de producción: `/dev/buzon` da 404 y sin `RESEND_API_KEY` no arranca).
- **Commit:** `test(web): ✅ E2E sobre el build de producción y buzón de desarrollo`

#### F0-T15 · Pantallas de registro y entrada
- [x] Hecha
- **Hace:** `/registro`, `/entrar` y el reenvío del enlace de `/verificar` según [FLUJO §1](../FLUJO.md#1-registro-y-verificación), con handle validado en vivo (`GET /api/auth/handle-available`, TRD D36) y zona horaria detectada. Al terminar: formularios con react-hook-form y esquemas de core; inputs a 16 px y botones con zona táctil de 44 px; handle validado mientras se escribe; zona horaria detectada del navegador; mensajes neutros que no revelan si un email existe; filas 55, 57 y 58 de §4.
- **Tests primero:** `auth.sign-up-no-email-enumeration` (E2E), `auth.signup-not-in-allowlist` (E2E), `auth.handle-available-rate-limited`, `a11y.axe-pages` (registro, entrada y verificación, en claro y en oscuro).
- **Commit:** `feat(web): ✨ registro y entrada con handle validado en vivo`

#### F0-T15b · Recuperar la contraseña
- [x] Hecha
- **Hace:** `/recuperar` según [FLUJO §1](../FLUJO.md#1-registro-y-verificación): pedir el enlace (mensaje neutro) y, con `?token=`, fijar la contraseña nueva; el enlace del email lleva a esa página, no a la API. Al terminar: se cierran las demás sesiones y, si el email está verificado, se entra con una sesión nueva; enlace «¿Olvidaste tu contraseña?» en `/entrar`.
- **Tests primero:** `auth.password-reset-flow` (E2E), `auth.password-reset-signs-in-only-verified`, `a11y.axe-pages` (recuperar).
- **Commit:** `feat(web): ✨ recuperar la contraseña desde el email`

#### F0-T16 · Crear workspace y destino tras entrar
- [x] Hecha
- **Hace:** el cliente tRPC de la web (llamadas desde el servidor y TanStack Query en el navegador); `/w/nuevo` según [FLUJO §2](../FLUJO.md#2-crear-workspace), que tras crear activa el workspace (`set-active`) y lleva a `/me`; las versiones mínimas de `/me` (nombre del workspace activo y acceso a sus ajustes) y `/compartido` («Aún no te han compartido nada»); y el inicio tras entrar del mapa de rutas: sin workspace, `/w/nuevo`, y un guest sin otra membresía, `/compartido`. Resuelve las filas 54, 59, 64 y 66 de §4.
- **Tests primero:** `workspace.create-and-land` (E2E: quien confirma su email ve el formulario; crear lleva a `/me` con ese workspace; fuera de la lista permitida, 404), `a11y.axe-pages`.
- **Commit:** `feat(web): ✨ crear workspace y llegar a su inicio`

#### F0-T16b · Ajustes del workspace: general, personas y propiedad
- [x] Hecha
- **Hace:** `/w/<slug>/ajustes/{general,personas,propiedad}` según [FLUJO §3 y §5](../FLUJO.md#5-personas-y-transferencia-de-propiedad), con la vista reducida para member: renombrar; borrar y transferir confirmados con la clave; invitar, cancelar y reenviar; cambiar rol y quitar. Un member ve nombre, handle y avatar, sin acciones. Tras crear un workspace, el paso «Invitar personas (ahora o más tarde)» de FLUJO §2 antes de `/me`, y en `/me` el acceso a los ajustes. Resuelve las filas 47 y 48.
- **Tests primero:** `can.member-sees-handles-not-emails` (E2E), `a11y.axe-pages`.
- **Commit:** `feat(web): ✨ gestionar el workspace, sus personas y su propiedad`

#### F0-T16c · Aceptar una invitación
- [x] Hecha
- **Hace:** `/invitacion/<id>` según [FLUJO §4](../FLUJO.md#4-aceptar-invitación): con el email fijado, crear cuenta o entrar y volver a la invitación tras verificar; con otra cuenta, el aviso y «Cerrar sesión»; inválida, el mensaje. Resuelve la fila 52.
- **Tests primero:** `auth.invitation-accepted-by-other-email` (E2E), `a11y.axe-pages`.
- **Commit:** `feat(web): ✨ aceptar invitaciones con cuenta nueva o existente`

#### F0-T16d · Cambio atómico del workspace activo
- [x] Hecha
- **Hace:** el cambio de workspace activo comprueba y escribe en una sola transacción de `core`, y las mutaciones leen el activo de la base, no de la cookie cacheada. Resuelve las filas 41 y 50. Toca la autenticación: se empieza en modo plan.
- **Tests primero:** dos `set-active` solapados con una membresía que desaparece; respuestas fuera de orden con la cookie cacheada.
- **Commit:** `fix(core): 🐛 cambio de workspace activo atómico`

#### F0-T17 · Worker con WebSocket, listener y canales básicos
- [x] Hecha
- **Hace:** `apps/worker` con `Bun.serve` en `WS_PATH` (en desarrollo, la web conecta a `WS_PUBLIC_URL=ws://localhost:3001/ws`; en producción, al mismo origen), y un segundo `webServer` en la configuración de Playwright que arranca el worker sobre la misma base efímera de los E2E, autenticación por cookie con `Origin`, listener `LISTEN foco_events` que despierta al consumidor del outbox ([TRD §7](../TRD.md#7-eventos-de-dominio), punto 5: único camino de entrega, con barrido al arrancar, al reconectar y cada 30 s), protocolo de [TRD §8](../TRD.md#8-tiempo-real) con canales `ws:` y `user:` autorizados por casos de uso de `core`, cierre 4001 al revocar sesiones. Al terminar: Bun.serve en WS_PATH con Origin comprobado y cookie de Better Auth; suscripción autorizada por core; un guest nunca entra al canal ws.
- **Tests primero:** `ws.cross-origin-upgrade-rejected`, `ws.upgrade-on-wrong-path-rejected`, `ws.cookie-stolen-but-session-revoked`, `auth.session-revoked-closes-ws`, `ws.user-channel-not-spoofable`, `ws.guest-cannot-sub-workspace-channel`, `events.workspace-deleted-survives-cascade` (sockets), `events.missed-notify-recovered` (parte de entrega por socket), `realtime.oversized-event-delivered`.
- **Commit:** `feat(worker): ✨ servir websocket con sesión y canales ws y user`

#### F0-T18 · Jobs con pg-boss y salud
- [x] Hecha
- **Hace:** pg-boss en el worker (sondeo de 1 s); el consumidor del outbox de T17 pasa a encolar `event.process` en la misma transacción en que borra la fila ([TRD §7](../TRD.md#7-eventos-de-dominio), punto 5), `/health` en el worker y `/api/health` (agregado y `?scope=self`) en la web ([TRD §13](../TRD.md#13-despliegue)). Al terminar: scope=self evita que una caída del worker reinicie la web.
- **Tests primero:** `health.503-when-db-down`, `health.503-when-worker-down`, `events.missed-notify-recovered` (contra el Postgres de compose, D29).
- **Commit:** `feat(worker): 🩺 jobs con pg-boss, barrido del outbox y salud`

**Listo cuando:** el E2E registro → crear workspace → invitar → aceptar pasa contra `next start` con `FOCO_ENV=test`; un evento llega por socket solo a quien puede verlo y se recupera tras perder el `NOTIFY`; la web sigue sana con el worker caído; H6 resuelta.

### Hito 5 · Despliegue y CI

**Objetivo:** imágenes de producción, integración continua, semilla de desarrollo y el primer despliegue en Coolify con copias y restauración probadas.

#### F0-T19 · Imágenes de producción y compose de Coolify
- [x] Hecha
- **Hace:** `docker/web.Dockerfile` (build con Bun, ejecución en Node standalone), `docker/worker.Dockerfile`, `compose.coolify.yml` con `migrate`, `web` y `worker`, límites de memoria y volumen `attachments`. Verifica H10 en un Coolify real o deja la verificación como tarea del autor si no hay acceso. Al terminar: web construida con Bun y ejecutada en Node standalone; worker en Bun; servicio migrate de un solo uso antes de web y worker; usuario sin privilegios y límites de memoria en cada servicio.
- **Tests primero:** `infra.images-non-root`, `env.missing-variable-fails-fast` (contra las imágenes).
- **Commit:** `build(infra): 📦️ imágenes de web y worker y compose para Coolify`

#### F0-T19b · Endurecer la base y el alta
- [x] Hecha
- **Hace:** cierra las filas pendientes de las revisiones que no son de imágenes: `TRUNCATE` bloqueado en la base de la aplicación (fila 25), altas simultáneas y respuestas solapadas del mismo email sin delatar la cuenta (filas 31, 34 y 36) y sonda de salud con límite real (fila 84). Toca la autenticación: pasa por modo plan.
- **Tests primero:** los de cada fila (§4).
- **Commit:** `fix(core): 🔒️ truncate bloqueado, altas concurrentes y sonda acotada`

#### F0-T20 · Integración continua
- [x] Hecha en local: `scripts/ci.test.sh` y `scripts/ci-workflow.test.ts`. Que GitHub bloquee la fusión de un PR en rojo necesita push y la regla de rama del autor: fila 85, en F0-T22.
- **Hace:** workflow de GitHub Actions: formato, lint, typecheck, tests, E2E, `scripts/check-secrets.sh` con clon completo (`fetch-depth: 0`), los tests de los scripts (`scripts/*.test.sh`) y validación de todos los mensajes de commit del PR. Al terminar: un job por comprobación; la fusión exige todas en verde; valida el mensaje de cada commit del PR con check-commit-msg.
- **Tests primero:** `ci.blocks-on-failure` (rama de prueba con un fallo de cada tipo).
- **Commit:** `ci(ci): 👷 comprobar formato, lint, tipos, tests, secretos y commits`

#### F0-T21 · Semilla de desarrollo
- [x] Hecha
- **Hace:** `bun run db:seed` con cuenta demo verificada y workspace `FOC`; se niega en producción.
- **Tests primero:** `seed.refuses-production`.
- **Commit:** `chore(db): 🌱 semilla de desarrollo con cuenta demo y workspace FOC`

#### F0-T22 · Despliegue, copias y restauración
- [ ] Hecha. **Preparada (2026-12-22):** copia de adjuntos, `scripts/restore.sh` y `ops.restore-roundtrip` (`scripts/restore.test.sh`, en el job `images`) en verde; README con la configuración de las copias en Coolify y la restauración. **Pendiente del autor:** el despliegue en Coolify con `/api/health`, H10 en Coolify, las dos copias programadas, `restore.sh` en el servidor y las filas 85 a 89.
- **Hace:** despliegue en Coolify siguiendo el [README](../../README.md#despliegue-en-coolify), copias diarias de base y adjuntos, `scripts/restore.sh` (`pg_dump` y `pg_restore` de la imagen `postgres` de la misma versión que el servidor, no el cliente de `dev`), y el README actualizado con lo que se haya aprendido. Incluye la comprobación de la CI en GitHub (fila 85). Requiere VPS, dominio y cuenta de Resend del autor; sin ellos, la tarea queda preparada y marcada como pendiente del autor. El primer despliegue se verifica desde la rama del hito, porque `compose.coolify.yml` aún no está en `main`; al cerrar F0, Coolify pasa a desplegar `main` y se repite `/api/health` tras la primera fusión. Al terminar: despliegue automático con migrate, web y worker; copia diaria de base y adjuntos con retención de 7 días; restore.sh probado de ida y vuelta.
- **Tests primero:** `ops.restore-roundtrip`.
- **Commit:** `ci(infra): 🚀 desplegar en Coolify con copias diarias y restauración`

#### F0-T23 · Cierre de la fase 0
- [x] Hecha. **Sesión de ataque (2026-12-22)** con los siete atacantes sobre una instancia propia (web, worker y base aparte): cuatro hallazgos. Tres van como tests y arreglados: `api.mutation-same-origin`, `auth.list-sessions-without-tokens` y `auth.name-without-controls`. El cuarto (los límites por IP leen `x-forwarded-for`) depende del proxy de Coolify y va en la fila 90. H1–H7 resueltas. **Pendiente del autor:** H10 en Coolify (F0-T22).
- **Hace:** todos los tests con F0 en verde; sesión de ataque manual con los atacantes de [TESTING-ADVERSARIAL §3](../TESTING-ADVERSARIAL.md#3-atacantes) sobre lo construido; hallazgos añadidos como tests; hipótesis H1–H7 y H10 resueltas en el TRD.
- **Tests primero:** los que salgan de la sesión manual (cada uno, rojo y luego verde).
- **Commit:** `test(core): ✅ cerrar F0 con la batería adversarial y el ataque manual`

**Listo cuando:** CI bloquea una fusión con un test en rojo, un commit inválido o un secreto; el despliegue en Coolify responde `/api/health`; `ops.restore-roundtrip` en verde; H10 resuelta; la checklist de §5 completa.

---

## §4. Hallazgos conocidos

| # | Hallazgo | Cómo se verifica | Tarea |
|---|---|---|---|
| 1 | H1: la clave del workspace debe asignarse en `beforeCreateOrganization` porque la columna es `NOT NULL`. | Test de creación de workspace; resultado en TRD §16. | F0-T09 (resuelto) |
| 2 | H2: Better Auth escribe con su propia conexión y sus hooks no comparten su transacción. | Ídem. | F0-T09 (resuelto) |
| 3 | H3: las rutas HTTP del plugin `organization` no miran el rol. | `auth.organization-http-routes-closed`. | F0-T09 (resuelto) |
| 4 | H4: `createOrganization` no reescribe la cookie cacheada. | Test de cambio de workspace activo. | F0-T09 (resuelto) |
| 5 | H5: `resend` reenvía la invitación con su rol y grant antiguos. | `auth.invite-resend-uses-current-data`. | F0-T09 (confirmada), F0-T12 |
| 6 | H6: `next dev` recompila durante los E2E. | E2E contra `next build` y `next start` con artefactos fuera de `apps/web`. | F0-T14b (resuelto) |
| 7 | H7: el hook `afterAddMember` no sabe quién actúa. | Eventos de membresía emitidos por el caso de uso de `core`. | F0-T09 (resuelto) |
| 8 | H8 (en parte): `react/jsx-no-literals` detecta texto escrito en JSX, pero no el que llega por una variable. | Test que recorre los componentes de `apps/web` y falla con texto visible que no sale de `messages/es.json`, también en variables (`i18n.no-literal-text-in-components`). | F0-T14b (resuelto) |
| 9 | H10: Coolify respeta `depends_on` con `service_completed_successfully` para `migrate`. | Despliegue real con una migración. | F0-T22 |
| 10 | Revisión de F0-T01: con `FOCO_ENV=test` el envío va siempre al buzón local aunque haya `RESEND_API_KEY` (el servicio `e2e` monta el clon y su `.env`), y la imagen `e2e` lleva el mismo Node mayor que la web (26) en vez del que trae Playwright. | `email.dev-mailbox-absent-in-production` y un E2E con `RESEND_API_KEY` definida. La elección del transporte ya la hace `chooseTransport` (F0-T10, con test); falta el E2E. | F0-T14b (resuelto) |
| 11 | Revisión de F0-T01: `scripts/check-secrets.sh` debe guardar la ruta absoluta de su carpeta temporal (un `TMPDIR` relativo lo rompe al cambiar de directorio). | Escenario nuevo en `scripts/check-secrets.test.sh`. **Resuelto.** | F2-T14m |
| 12 | Revisión de F0-T03: `check-commit-msg.ts` quita solo comentarios con `#`; debe respetar `core.commentChar` si alguien lo configura. | Caso en `scripts/check-commit-msg.test.ts`. **Resuelto.** | F2-T14m |
| 13 | Revisión de F0-T04: `loadEnv("migrate")` no debe validar `FOCO_ENV`, que en la tabla del README es solo de web y worker. | Caso en `env.missing-variable-fails-fast`. | F0-T05 (resuelto) |
| 14 | Revisión de F0-T04: con `WS_PATH=//` la comprobación de ruta canónica lanza `new URL` fuera de Zod; hay que guardar el parse para que `loadEnvOrExit` nombre la variable. | Caso en `env.missing-variable-fails-fast`. | F0-T17 (resuelto) |
| 15 | Revisión de F0-T04: `log.ts` debe ocultar también cabeceras `Cookie:` y `Set-Cookie:` escritas dentro de un mensaje o de un error. | Caso en `logs.redact-secrets`. | F0-T17 (resuelto) |
| 16 | Revisión de F0-T04b: con remoto, el hito se fusiona por PR con rebase y `develop` local se sincroniza después; la fusión local por avance rápido de CLAUDE.md vale solo mientras no hay remoto, o las dos `develop` divergen. | CLAUDE.md y ESTANDARES §9 distinguen el cierre sin remoto del cierre por PR. | F0-T20 (resuelto) |
| 17 | Revisión de F0-T04b: en el paso 7 del [ciclo](./README.md#ciclo-de-una-tarea), `.git/<id-de-tarea>.msg` copiado tal cual en Bash es una redirección. | Ejemplo ejecutable con `TAREA=F0-T05`. | F0-T05 (resuelto) |
| 18 | F0-T05: la base no impide cambiar `organization.key`, que el TRD §5 declara inmutable; ningún caso de uso debe ofrecerlo. | Test de que renombrar un workspace no cambia su clave. | F0-T11 (resuelto) |
| 19 | F0-T05: la base no impide un grant para quien no es guest del workspace (DP-12); lo garantizan los casos de uso. | Caso en los tests de invitaciones y grants. | F0-T12 (resuelto) |
| 20 | F0-T05: el mundo estándar aún no tiene tokens (TESTING-ADVERSARIAL §2); la tabla `api_tokens` llega en F2. | El mundo añade los tokens de cada combinación de scopes, uno revocado y uno caducado. | F2-T06 |
| 21 | Revisión de F0-T05: `src/db/migrate.ts` usa un `Pool`; si Postgres rechaza el `BEGIN` sin cerrar la conexión, el cliente no vuelve al pool y `pool.end()` espera para siempre. | Un `Client` dedicado que se cierra en `finally`; test con un servidor que rechaza el `BEGIN`. | F0-T19 (resuelto) |
| 22 | Revisión de F0-T05: la migración crea tablas sin esquema y las FK apuntan a `public`; con un rol cuyo esquema va antes en `search_path`, la primera migración falla. | `search_path=public` fijado en la conexión de `migrate`; prueba con ese rol. | F0-T19 (resuelto) |
| 23 | Revisión de F0-T06: TRD §7 fija `transaction_timeout = 30s` en las conexiones de `core`; aún no hay fábrica de conexiones (solo `migrate` y PGlite). | La conexión de web y worker fija el ajuste; test de una transacción que lo supera y se aborta. **Resuelto en F1-T21** (`connect.ts`); en F0-T09 se quedó sin hacer. | F0-T09 |
| 24 | Revisión de F0-T06: `registry.test.ts` solo busca casos de uso en `src/usecases/*/*.ts`; uno fuera de esa profundidad no se comprobaría. | Búsqueda recursiva que rechaza los mal ubicados. | F0-T11 |
| 25 | Revisión de F0-T06: `TRUNCATE events` se salta el trigger que impide borrar eventos; los tests lo usan para limpiar. | Bloquear `TRUNCATE` en la base de la aplicación y limpiar los tests con bases aisladas. | F0-T19b (resuelto) |
| 26 | Revisión de F0-T07: `authorize()` responde `Forbidden` a un guest que pide `workspace.subscribe` o `workspace.activity`, porque sí puede leer el workspace; esos canales le son invisibles y deben dar `NotFound` (`ws.guest-cannot-sub-workspace-channel`). | Caso en los tests de `can` y en el del canal. | F0-T17 (resuelto) |
| 27 | Revisión de F0-T08: si `createContext()` falla (por ejemplo, `getSession()` sin base), tRPC formatea el error sin pasar por el middleware y no queda log de la petición. | `onError` del adaptador con un `requestId` generado antes del contexto; test con un contexto que falla. | F0-T13 (resuelto) |
| 28 | Revisión de F0-T08: `errorDiagnostics` registra el mensaje de un `ZodError` de salida (5xx), que puede citar claves o valores del objeto rechazado. | Describir los `ZodError` solo por ruta y código de cada issue; caso en `api.errors-no-internals`. | F0-T13 (resuelto) |
| 29 | F0-T09 (H4): si `workspaces.create` escribe el workspace activo en la sesión, la cookie cacheada no lo refleja hasta 60 s. | Tras crear, la web llama a `organization/set-active` (o el caso de uso devuelve lo necesario para que lo haga); test que crea y lee la sesión al momento. | F0-T11 (resuelto) |
| 30 | F0-T09: el límite por IP de Better Auth lee `x-forwarded-for` (los propios, desde F2-T14d, cuentan por la última, la que escribe el proxy); detrás del proxy de Coolify hay que comprobar que el proxy sustituye la cabecera del cliente en vez de añadirle valores. | Petición con `x-forwarded-for` falso contra el despliegue real; si no la sustituye, configurar `advanced.ipAddress.trustedProxies`. | F0-T22 |
| 31 | Revisión de F0-T09: dos altas simultáneas del mismo email con handles distintos pueden pasar la búsqueda de Better Auth a la vez; la perdedora recibe 422 en vez del acuse neutro. | En el hook `after`, ante el 422 de alta fallida, comprobar si el email ya existe y responder el acuse; test con altas concurrentes contra Postgres real (`test/pg.ts`). | F0-T19b (resuelto) |
| 32 | Revisión de F0-T09: la comprobación de membresía de `set-active` y la del plugin no son atómicas; si la membresía desaparece entre ambas, el plugin responde 403 y vacía el activo. | Hacer el cambio de activo en `core` (misma transacción que la comprobación) o volver a fijar el activo anterior; test que quita la membresía entre ambas. | F0-T11 (resuelto) |
| 33 | F0-T09 (D31): el enlace de verificación lleva a `/verificar?token=…`, que aún no existe. | Página con «Confirmar mi email» que llama a `/api/auth/verify-email` al pulsar; E2E que abre el enlace sin pulsar (no verifica) y pulsando (verifica y entra). | F0-T14b (resuelto) |
| 34 | Revisión de F0-T09: dos respuestas de alta del mismo email que se solapan en un navegador pueden dejar la cookie simulada encima de la real; y un alta por `auth.api` sin petición no guarda prueba (Foco no la usa). | Conservar la prueba real ante respuestas solapadas (p. ej., no sobrescribir una cookie más reciente) y exigir petición en el alta; tests de ambos casos. | F0-T19b (resuelto) |
| 35 | Revisión de F0-T09: los tests de `auth.password-change-closes-sessions` prueban los triggers por SQL, no una carrera real a dos conexiones (inicio de sesión con la contraseña antigua solapado con un restablecimiento) a través del manejador. | Test determinista contra Postgres real (`test/pg.ts`) que detiene el inicio de sesión entre leer la contraseña y crear la sesión, restablece y comprueba que no queda sesión. | F0-T13 (resuelto) |
| 36 | Revisión de F0-T09: si la petición de alta ya trae una cookie de prueba para ese email, el alta real la sustituye y la simulada la conserva; el `Set-Cookie` delata que la cuenta existía. | El alta real reutiliza como prueba la cookie que ya traiga la petición (guardando su hash), para que ambas respuestas dejen la misma cookie; test que compara los `Set-Cookie` de ambos casos. | F0-T19b (resuelto) |
| 37 | Revisión de F0-T09: `image` admite 2048 caracteres que JSON escapa, y la cookie de sesión cacheada puede pasar de 16 KiB; `name: null` en `update-user` llega a la base como error en vez de 400. | `image` solo como URL `https:` ASCII (o fuera de la caché de sesión) y `name` no nulo, validados en el router de cuenta; tests de ambos límites. | F0-T13 (resuelto) |
| 38 | Revisión de F0-T10: `createDevMailbox` acepta una transacción como `Db`; dentro de ella `save` abre un savepoint y Drizzle ignora el aislamiento pedido, así que dos transacciones REPEATABLE READ concurrentes podrían dejar 501 emails. | Que el buzón solo se cree con la conexión de nivel superior (tipo o comprobación que rechace una transacción); test. | F0-T14b (resuelto) |
| 39 | Revisión de F0-T10: `EmailSendError` copia `error.name` y `statusCode` tal como los devuelve Resend, sin validar su forma. | Mapear los nombres a una lista de códigos conocidos, aceptar solo estados HTTP numéricos y usar un motivo fijo para lo demás; test con respuestas malformadas. | F0-T14b (resuelto) |
| 40 | Revisión de F0-T11: el trigger `member_owner_required` vigila cambios y bajas de un owner, pero un `INSERT` en `organization` sin membresía owner al confirmar no se comprueba. | Trigger diferido también sobre `organization` (pasando los fixtures de tests a insertar workspace y owner en una transacción); test que inserta un workspace sin owner. | F0-T12 (resuelto) |
| 41 | Revisión de F0-T11: si una misma sesión activa C mientras otra petición a B falla por perder la membresía, el plugin vacía C y el hook devuelve A. | Cambio de activo atómico en `core` (comprobación y escritura en una transacción) o condición sobre el valor exacto que vació el plugin; test con dos `set-active` solapados. | F0-T16d (resuelto) |
| 42 | Revisión de F0-T11: `workspaces.suggestKey` exige sesión pero no la lista permitida, así que cualquier cuenta puede sondear qué claves están ocupadas. | Aplicar la misma comprobación que `workspaces.create` (404 fuera de la lista); test. | F0-T13 (resuelto) |
| 43 | Revisión de F0-T12: los eventos `invitation.*`, `grant.created` y `member.role_changed` llevan ids de invitación, roles y grants que un member no puede ver (DP-06), y el canal del workspace llega a los members. | Reparto y bitácora de esos eventos solo para quien tiene `members.manage` (o versión recortada para el resto); test de que un member no los recibe ni los lee. | F0-T17 (resuelto) |
| 44 | Revisión de F0-T12: `invitations.resend` renueva una invitación de guest sin validar su grant (esquema y workspace del recurso), así que puede reactivar una manipulada o cuyo recurso ya no existe. | Validar rol y grant como al aceptar (404 si no cuadran) antes de renovar; test. | F0-T13 (resuelto) |
| 45 | Revisión de F0-T12: el trigger `organization_owner_required` solo mira inserciones nuevas; una base con un workspace sin owner anterior a la migración 0006 lo conserva. | Comprobación en la migración (o en el arranque) que falle con un diagnóstico si hay workspaces sin owner; test sobre una base con uno. | F0-T19 (resuelto) |
| 46 | Revisión de F0-T13: `sessionReaderFrom` descarta las cabeceras de `getSession`; las respuestas de tRPC no renuevan la cookie cacheada ni la de sesión cuando Better Auth la extiende. | `getSession` con `returnHeaders` y copiar sus `Set-Cookie` a `resHeaders` del adaptador; test que comprueba la cookie renovada en una respuesta de tRPC. | F0-T14 (resuelto) |
| 47 | Revisión de F0-T13: `workspaces.transferOwnership` con un `toUserId` mal formado da 500 (comparación con la columna uuid) y con uno que no es miembro, 400. | Resolver el destino en `core`: 404 si no es uuid o no es miembro; `target_not_admin` solo para un miembro visible que no es admin; test. | F0-T16b (resuelto) |
| 48 | Revisión de F0-T13: el email de transferencia enlaza a `/w/<slug>`, que no está en el mapa de rutas de F0. | Enlazar a una ruta del mapa (`/w/<slug>/ajustes/propiedad` o la de inicio del workspace cuando exista); test del enlace. | F0-T16b (resuelto) |
| 49 | Revisión de F0-T14: el árbol de `.next/standalone` no incluye `.next/static` (ni `public/`); servido con `node apps/web/server.js`, CSS, fuentes y scripts darían 404. | La imagen de la web copia `.next/static` (y `public/` si existe) junto a `server.js`; comprobación de que la página carga su CSS desde la imagen. | F0-T19 (resuelto) |
| 50 | Revisión de F0-T14: una respuesta de tRPC que renovó `session_data` y llega después de un `set-active` devuelve al navegador la cookie cacheada con el workspace anterior, hasta que caduca (60 s). | Junto con la fila 41: el cambio de activo en `core` y el workspace activo leído de la base en toda mutación; test con las respuestas fuera de orden. | F0-T16d (resuelto) |
| 51 | Revisión de F0-T14: `check-contrast` solo lee el primer bloque `@theme` y el primer `.dark` de `tokens.css`; un segundo bloque que redefina un color no se comprobaría. | Leer todos los bloques (o fallar si hay más de uno de cada); test. | F0-T14b (resuelto) |
| 52 | Revisión de F0-T14b: tras confirmar el email, `/verificar` lleva siempre a `/w/nuevo`; quien se registró desde una invitación (y no está en la lista permitida) debería volver a `/invitacion/<id>` (FLUJO §1). | El alta desde la invitación guarda su destino (por ejemplo, `callbackURL` validado como ruta de la propia web) y `/verificar` lo respeta; E2E del alta invitada. | F0-T16c (resuelto) |
| 53 | Revisión de F0-T14b: los E2E usan cuentas fijas de `FOCO_SIGNUP_EMAILS`; con `--repeat-each` o un reintento tras el alta, el segundo intento encuentra la cuenta ya creada y no prueba la primera verificación. | Cuentas por intento (lista permitida generada para la ejecución o base restaurada entre intentos) antes de activar reintentos en CI. **Resuelto.** | F2-T14m |
| 54 | Revisión de F0-T14b: tras confirmar el email, `/verificar` lleva a `/w/nuevo`, que hasta F0-T16 no existe (404). | F0-T16 crea `/w/nuevo` y su E2E comprueba lo que ve quien acaba de confirmar, no solo la URL. | F0-T16 (resuelto) |
| 55 | Revisión de F0-T14b: el comprobador de texto visible lee `aria-label` pero no resuelve `aria-labelledby` hacia un elemento oculto, así que un nombre accesible fuera del catálogo pasaría. | Comprobar el nombre accesible calculado (o resolver `aria-labelledby`) y un caso de regresión. | F0-T15 (resuelto) |
| 56 | Revisión de F0-T14b: `test:e2e` lanza el build con `bun --no-env-file`, pero el `build` raíz abre otro `bun run` sin esa opción, que podría leer el `.env` del clon. | Llamar al build del paquete web directamente sin `.env` y un caso que lo compruebe con un `.env` de prueba. **Resuelto:** no ocurría, `--no-env-file` llega al segundo `bun run`; lo comprueba `scripts/e2e-build.test.ts`. | F2-T14m |
| 57 | Revisión de F0-T14b: check-contrast cuenta `@theme` y `@theme static`, pero no un `@theme inline` (u otro modificador) que redefina un color. | Contar los bloques `@theme` con cualquier modificador y un caso de regresión. | F0-T15 (resuelto) |
| 58 | Revisión de F0-T14b: el botón «Confirmar mi email» baja a 40 px desde `md`; DESIGN-SYSTEM pide 44 px de zona táctil aunque se vea de 40. | Zona táctil de 44 px en los botones de las pantallas de cuenta. | F0-T15 (resuelto) |
| 59 | Revisión de F0-T15: tras entrar sin `volver`, `/entrar` lleva a `/` (y de ahí a `/me`); quien no tiene ningún workspace debería ir a `/w/nuevo` y un guest a `/compartido` (FLUJO, inicio tras entrar). | `/me` resuelve el destino desde las membresías de la sesión y un E2E de cada caso. | F0-T16 (resuelto) |
| 60 | Revisión de F0-T15: si el handle cambia mientras el alta está en curso, un `HANDLE_TAKEN` tardío marca como ocupado el valor nuevo. | Aplicar los errores del servidor solo si el campo conserva el valor enviado. | F0-T15b (resuelto) |
| 61 | Revisión de F0-T15: el 429 del reenvío (límite por IP) dice «Ya te enviamos un enlace hace poco» aunque quien comparte IP no haya recibido nada. | Texto que pida esperar sin afirmar un envío. | F0-T15b (resuelto) |
| 62 | Revisión de F0-T15: los enlaces sueltos de las pantallas de cuenta («Ir a Entrar», «Entrar») no tienen zona táctil de 44 px. | Enlaces independientes con 44 px y el test de zonas táctiles ampliado a enlaces. | F0-T15b (resuelto) |
| 63 | Revisión de F0-T15: el E2E del `volver` externo usa credenciales incorrectas, así que no prueba la navegación tras un 200. | Entrar con una cuenta verificada y `volver` externo, y comprobar que acaba en una ruta propia. | F0-T15b (resuelto) |
| 64 | Revisión de F0-T15b: al cambiar la contraseña sin entrar, `/recuperar` monta la confirmación y lleva el foco a «Ir a Entrar» a la vez; un lector de pantalla puede leer solo el enlace. | Región de estado presente antes de enviar (o confirmación asociada al enlace enfocado), como patrón común de los formularios. | F0-T16 (resuelto) |
| 65 | Revisión de F0-T15b: si otra sesión revoca la recién creada antes de atarla, la respuesta dice `superseded` aunque la contraseña siga vigente. | Comprobar que la credencial cambió de verdad (como en el camino de error) antes de responder `superseded`. | F2-T14e (resuelto) |
| 66 | Revisión de F0-T15b: en «Pedir el enlace», si se corrige el email mientras la petición está en curso, la confirmación aparece bajo el email nuevo. | Campo de solo lectura durante el envío o confirmación ligada al valor enviado. | F0-T16 (resuelto) |
| 67 | Revisión de F0-T16: el inicio fija el activo comprobando antes en el navegador que no cambió (`get-session`), pero entre esa lectura y `set-active` otra pestaña aún puede cambiarlo y quedar sobrescrita. | Condición en el servidor: `set-active` solo si el activo sigue siendo el visto, dentro del cambio atómico de la fila 41. | F0-T16d (resuelto) |
| 68 | Revisión de F0-T16: tras un `key_taken`, la sugerencia rechazada sigue en la caché (30 s) y puede volver a rellenar la misma clave ocupada. | Invalidar `workspaces.suggestKey` tras un conflicto sin pisar una clave escrita a mano; E2E. | F0-T16b (resuelto) |
| 69 | Revisión de F0-T16: con una cookie que ya no vale, `loadFromApi` vuelve a la ruta sin su consulta (`/me?x=1` → `volver=/me`), a diferencia del proxy. | Pasar a `loadFromApi` la ruta con su consulta (o leerla de la petición); test. | F0-T16b (resuelto) |
| 70 | Revisión de F0-T16b: al abrir los ajustes de otro workspace, «Ir a Mis tareas» puede llegar a `/me` antes de que termine `ActivateWorkspace`, o cancelarla al desmontarse. | Activar en el servidor o esperar a la activación antes de salir; junto con el cambio atómico. | F0-T16d (resuelto) |
| 71 | Revisión de F0-T16b: en Personas, el rol elegido (`chosen`) no se reinicia si otro administrador cambia ese rol y la página se refresca; «Cambiar rol» podría deshacer el cambio ajeno. | Reiniciar la elección cuando llega otro rol (`key` con el rol) y test. | F0-T16c (resuelto) |
| 72 | Revisión de F0-T16b: el mensaje ICU de los grants (`settings.people.grant`) hace que la comprobación de textos visibles acepte cualquier texto con dos puntos. | Mensajes sin `select` (tipo y nivel por separado) y E2E con un guest con grants. | F0-T16c (resuelto) |
| 73 | Revisión de F0-T16b: en Propiedad, el nombre largo de un admin desborda la etiqueta del radio en móvil. | `min-w-0` y partir palabras en la etiqueta. | F0-T16c (resuelto) |
| 74 | Revisión de F0-T16c: la fila 72 queda resuelta en el render (un mensaje por tipo y nivel), pero el E2E de un guest con grants en Personas, y el nombre del recurso en `/invitacion/<id>`, necesitan proyectos y compartir (en F0 ningún grant puede crearse). | E2E de Personas con un guest con grants y nombre del recurso en la invitación. | F3-T01 |
| 75 | Revisión de F0-T16c: la vuelta tras verificar va a la invitación pendiente más reciente, no necesariamente a aquella desde la que se registró (si llega otra antes de verificar), y una cuenta de la lista permitida va a `/w/nuevo`. | Llevar el destino a través de la verificación (ruta validada de `/invitacion/<id>`) y usar la más reciente solo como respaldo; toca la autenticación, en modo plan. | F0-T16d (resuelto) |
| 76 | Revisión de F0-T16c: si aceptar confirma pero se pierde la respuesta, o se recarga tras fallar la activación, la página «Ya formas parte de …» solo ofrece «Ir al inicio», que abre el workspace activo anterior. | En el estado aceptado, «Abrir el workspace» que lo activa (sin volver a aceptar); junto con el cambio atómico del activo. | F0-T16d (resuelto) |
| 77 | Revisión de F0-T16c: el inicio puede elegir una invitación de guest pendiente cuyo recurso ya no existe (la vista previa la rechaza) y no cae a otra válida ni a `/compartido`. | Las mismas comprobaciones de la vista previa al elegirla (compartidas en `core/invitations`). | F0-T16d (resuelto) |
| 78 | Revisión de F0-T16d: antes de hidratar, «Ir a Mis tareas» de los ajustes navega sin esperar a la activación (y abrirlo en otra pestaña tampoco espera), así que con una carga lenta puede abrir el activo anterior. | Con la navegación de la web (selector de workspace), que el cambio de activo sea explícito o que el enlace solo esté activo tras la activación. | F2-T14j (resuelto) |
| 79 | Revisión de F0-T16d: `setActiveWorkspace` bloquea la membresía y después (clave foránea de la sesión) el workspace; `deleteWorkspace` los toma al revés, así que activar un workspace mientras su owner lo borra puede acabar en deadlock (Postgres aborta una de las dos). | Bloquear el workspace (`FOR KEY SHARE`) antes que la membresía en la misma sentencia y test pg de activar contra borrar. | F2-T14e (resuelto) |
| 80 | Revisión de F0-T16d: dos activaciones de ajustes en vuelo (abrir B y enseguida C) pueden confirmar en otro orden, y «Ir a Mis tareas» solo espera a la última. | Encadenar las activaciones de una pestaña (la última abierta gana) y test. | F2-T14j (resuelto) |
| 81 | Revisión de F0-T16d: el E2E de la fila 70 usa un retraso fijo; no garantiza que el clic ocurra con la activación en vuelo ni tras hidratar. | Retener la petición hasta después del clic y comprobar que la navegación espera a liberarla. | F2-T14j (resuelto) |
| 82 | Revisión de F0-T17: el consumidor del outbox retiene su conexión mientras `filterRecipients` abre otra; con un pool de una sola conexión (`connectDb({ max: 1 })`) la entrega se atasca. El worker usa el tamaño por defecto (10). | Rechazar al arrancar un pool menor de 2 o pasar la transacción del outbox a los casos de uso de reparto; test. | F0-T18 (resuelto) |
| 83 | Revisión de F0-T17: entre que `filterRecipients` decide y el worker envía, un cambio de rol confirmado en ese instante no se ve (p. ej., un admin degradado recibe una invitación ya decidida). El evento del cambio dispara la recomprobación antes de cualquier evento posterior, así que la ventana es de un solo evento ya en curso. | Decidir si se acepta (documentarlo en el TRD §8) o si el reparto debe ir bajo un candado compartido con los cambios de membresía. | F2-T14e (resuelto) |
| 84 | Revisión de F0-T18: si una conexión del pool deja de responder sin cerrarse, `pingDb` devuelve 503 a tiempo, pero su `SELECT 1` sigue ocupando esa conexión; cada plazo (2 s) puede lanzar otra sonda y, con la base así de mal mucho rato, agotar el pool. | Sonda con una conexión propia con límite real (`query_timeout` y cierre al vencer), o `keepAlive` y `query_timeout` en el pool de los servicios. | F0-T19b (resuelto) |
| 85 | Revisión de F0-T20: `ci.blocks-on-failure` se probó en local (`scripts/ci.test.sh` corre cada comprobación de `scripts/ci.sh` en un clon, en verde y con un fallo de cada tipo; `scripts/ci-workflow.test.ts` comprueba que el workflow tiene un job por comprobación). Falta verlo en GitHub. | El autor activa la regla de rama del README (Integración continua), sube una rama de prueba con un fallo, abre un PR y comprueba que el check falla y que la fusión queda bloqueada. | F0-T22 (autor) |
| 86 | Revisión de F0-T20: `scripts/ci.test.sh` (que cada comprobación falle con su fallo plantado) solo se corre en el equipo; ningún job de GitHub lo ejecuta, así que una regresión en `scripts/ci.sh` que deje de propagar un fallo pasaría la CI. | Un job `harness` que corra `scripts/ci.test.sh` en el runner (resolviendo el dueño de los archivos del clon y el proyecto de compose del `dev` principal) y verlo en verde en GitHub. | F0-T22 (con la fila 85) |
| 87 | Revisión de F0-T22: las dos copias se programan con 30 min de diferencia en Coolify; si el volcado de la base tarda más, la de adjuntos empieza antes de que termine y `restore.sh` rechaza la pareja, aunque las dos tareas digan que fueron bien. | Encadenar la copia de adjuntos al fin del volcado (o volcar la base desde la misma tarea del worker) y avisar si un día no queda pareja válida. | F0-T22 (autor, con las copias reales) |
| 88 | Revisión de F0-T22: `restore.sh` toma el fin del volcado de la fecha de modificación del archivo; al traerlo de un S3 o de otro servidor sin conservarla, rechaza una pareja válida. | Guardar el fin del volcado junto a la copia (un archivo hermano o el nombre) y leerlo de ahí. | F0-T22 (autor, con las copias reales) |
| 89 | Revisión de F0-T22: `restore.sh` no comprueba que la copia de base y la de adjuntos sean de la misma instalación; con dos instalaciones de Foco en un servidor, una pareja mezclada pasaría la comprobación de horas. | Identificador de instalación en las dos copias (p. ej., el de la base en un archivo dentro del `.tar.gz`) y compararlos antes de parar nada. | F0-T22 (autor, con las copias reales) |
| 90 | Sesión de ataque de F0-T23: los límites por IP de `/api/auth/*` leen la IP de `x-forwarded-for`; si el proxy de Coolify añade la del cliente a la que este manda en vez de sustituirla, rotando esa cabecera se salta el límite por IP (el de 10 intentos por email sigue cortando). | En Coolify, mandar varias peticiones con `x-forwarded-for` distintos y comprobar que el límite por IP corta igual; si no, tomar la IP que añade el proxy (la última). | F0-T22 (autor, con el despliegue) |


## §5. Checklist de salida

- [ ] Registro, invitación y despliegue funcionando de punta a punta.
- [x] Todos los tests con fase F0 de [TESTING-ADVERSARIAL](../TESTING-ADVERSARIAL.md) en verde.
- [ ] Hipótesis H1–H7 y H10 resueltas en [TRD §16](../TRD.md#16-hipótesis-por-verificar); H8 completa con su test.
- [ ] Hallazgos de §4 resueltos.
- [x] Revisión de seguridad de §6 marcada.
- [x] Sesión de ataque manual hecha y sus hallazgos convertidos en tests.
- [x] Documentación sincronizada con el código (README, TRD, FLUJO, este plan).
- [ ] Casilla F0 de [PRD §22](../PRD.md#22-checklist-de-salida) marcada en el commit de cierre; después, `develop` se fusiona a `main` ([cierre](./README.md#cierre-de-un-hito-y-de-una-fase)).

## §6. Revisión de seguridad (control → test)

| Control | Norma | Test |
|---|---|---|
| Registro solo con lista permitida o invitación vigente, sin revelar si un email existe | [PRD §6.1](../PRD.md#61-registro-y-sesión) | `auth.signup-not-in-allowlist`, `auth.sign-up-no-email-enumeration`, `auth.password-reset-flow` |
| Contraseñas, verificación obligatoria y límite de intentos | PRD §6.1; TRD D19 | `auth.password-policy`, `auth.unverified-cannot-act`, `auth.rate-limit-sign-in` |
| Rutas de organización de Better Auth cerradas, también las nuevas | TRD D5 | `auth.organization-http-routes-closed`, `auth.organization-new-route-closed` |
| Solo la lista permitida crea workspaces | DP-01 | `auth.non-allowlisted-cannot-create-workspace` |
| Invitaciones: no falsificables, del email correcto, vigentes, atómicas e idempotentes | [PRD §5.6](../PRD.md#56-invitar-a-un-proyecto-o-tarea) | `auth.forged-invitation-id`, `auth.invitation-accepted-by-other-email`, `auth.expired-invitation-rejected`, `auth.accept-invitation-idempotent`, `auth.accept-invitation-partial-failure-safe`, `auth.grant-json-tampering`, `auth.invite-resend-uses-current-data`, `auth.accept-invitation-adds-grants` |
| Un solo owner; transferir solo a un admin | DP-11 | `auth.single-owner`, `auth.transfer-only-to-admin` |
| `can()` por rol y grant; sin acceso, 404 | [PRD §5.4](../PRD.md#54-verificación) | `can.owner-allows-everything`, `can.admin-cannot-delete-workspace`, `can.member-reads-and-writes-but-not-manages`, `can.member-sees-handles-not-emails`, `can.guest-without-grant-denied`, `can.no-membership-denied-even-with-grant`, `can.deleted-membership-revokes-immediately`, `can.property-no-action-without-membership` |
| Quitar a alguien revoca su acceso y sus grants | PRD §6.3 | `auth.remove-member-deletes-grants`, `can.deleted-membership-revokes-immediately` |
| Sesión revocada cierra el socket; canales no suplantables | [TRD §8](../TRD.md#8-tiempo-real) | `auth.session-revoked-closes-ws`, `ws.cookie-stolen-but-session-revoked`, `ws.user-channel-not-spoofable`, `ws.guest-cannot-sub-workspace-channel` |
| Eventos solo tras el commit y entregados aunque se pierda un aviso | TRD D8 | `events.no-notify-on-rollback`, `events.missed-notify-recovered`, `events.notify-oversized-payload`, `realtime.oversized-event-delivered`, `events.workspace-deleted-survives-cascade` |
| Errores sin detalles internos | [ESTANDARES §1](../ESTANDARES.md#1-reglas-no-negociables) | `api.errors-no-internals` |
| Configuración validada al arrancar; logs sin secretos | PRD §18 | `env.missing-variable-fails-fast`, `logs.redact-secrets` |
| Emails escapados; buzón de desarrollo ausente en producción | PRD §6.1 | `xss.email-templates-escape`, `email.dev-mailbox-absent-in-production` |
| Sin secretos en el repositorio ni en el historial; commits validados | ESTANDARES §9 | `repo.no-secrets-in-history`, `repo.commit-msg-rejects-invalid`, `ci.blocks-on-failure` |
| Contenedores sin root | TRD §3 | `infra.dev-container-non-root`, `infra.images-non-root` |
| Semilla imposible en producción; copia restaurable | PRD §18 | `seed.refuses-production`, `ops.restore-roundtrip` |
| Rutas privadas sin sesión redirigen | [FLUJO](../FLUJO.md#mapa-de-rutas) | `auth.protected-route-redirects` |
| Mutaciones con cookie solo desde la propia web; sesiones listadas sin token; nombres sin controles (sesión de ataque) | [TRD §9](../TRD.md#9-autenticación-por-cliente) | `api.mutation-same-origin`, `auth.list-sessions-without-tokens`, `auth.name-without-controls` |

Se marca verificada en la tarea de cierre (F0-T23). **Verificada el 2026-12-22:** cada test de la tabla existe y pasa.

## §9. Desvíos

| ID | Fecha | Documento y sección | Qué dice | Qué se hace | Por qué | Documento a corregir |
|---|---|---|---|---|---|---|
| DV-F0-01 | 2026-12-21 | Plan (ciclo), ESTANDARES §7 | El timeout de los tests se fija en `bunfig.toml` (`[test]`). | `bun test --timeout 30000` en el script `test` y en el ciclo. | `bun test` ignora el timeout de `bunfig.toml` (comprobado en F0-T02). | README del plan y README (corregidos) |
| DV-F0-02 | 2026-12-21 | ESTANDARES §7 | `bun fmt` da formato a todo el repositorio. | Markdown excluido de `bun fmt` (`ignorePatterns`). | `bun fmt` reescribía tablas y listas de la documentación. | ESTANDARES §7 (corregido) |
| DV-F0-03 | 2026-12-21 | TRD §16 H8 | `react/jsx-no-literals` basta para la regla de textos. | Se cumple en parte; el resto lo cubre un test propio (§4 #8). | La regla no ve texto que llega por una variable. | TRD §16 (corregido) |
| DV-F0-04 | 2026-12-21 | Plan (preparación) | Codex corre en el contenedor `dev`. | Codex corre en WSL, desde la raíz del repo. | Dentro del contenedor su sandbox no puede crear namespaces; decisión del autor. | README del plan y CLAUDE.md (corregidos) |
| DV-F0-05 | 2026-12-21 | README, `compose.dev.yml` | Proyecto de Compose con nombre fijo. | Sin `name:`; el proyecto toma el nombre de la carpeta. | Un nombre fijo choca entre clones en el mismo equipo. | README (corregido) |
| DV-F0-06 | 2026-12-21 | README del plan, paso 5 | Repetir la revisión de Codex hasta que no quede nada por corregir. | Se commitea con la primera ronda sin P0 ni P1; P2 y P3 se anotan en §4. | F0-T01 llevó 37 rondas; decisión del autor. | README del plan (corregido) |
| DV-F0-07 | 2026-12-21 | ESTANDARES §9 | Una sola rama permanente, `main`, y PR por hito con rebase. | `main` y `develop`; el hito se fusiona a `develop` y se borra; `develop` pasa a `main` al cerrar la fase. | Decisión del autor. | ESTANDARES §9, AGENTS, CLAUDE (corregidos) |
| DV-F0-08 | 2026-12-21 | `scripts/check-commit-msg.ts` | El README del plan permite tareas partidas (`F1-T06a`). | `Refs` acepta una letra tras el número. | El validador las rechazaba. | Corregido en F0-T04b |
