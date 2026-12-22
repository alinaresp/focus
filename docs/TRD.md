# TRD — Foco

> **Estado:** especificación. No hay código todavía. Revisión 1, 2026-12-20.
>
> Implementa el [PRD](./PRD.md). Los términos son los del [glosario](../CONTEXT.md). Este documento es la **única fuente de versiones** del proyecto (sección 4) y de las decisiones técnicas (sección 15). Las reglas de código están en [ESTANDARES](./ESTANDARES.md), los tokens visuales en [DESIGN-SYSTEM](./DESIGN-SYSTEM.md) y las pruebas de ataque en [TESTING-ADVERSARIAL](./TESTING-ADVERSARIAL.md).

## 1. Principios

1. **Un despliegue, una base de datos.** Dos servicios (web y worker) más Postgres, orquestados por Coolify. Postgres es la única infraestructura: datos, identidad, búsqueda, cola, cron y pub/sub. Nada de Redis.
2. **El dominio vive en `packages/core`.** Web, worker, CLI y MCP son clientes delgados. Ninguna regla de negocio ni verificación de permisos existe fuera de `core`.
3. **Los eventos son la columna vertebral.** Toda mutación escribe un evento de dominio en la misma transacción. Tiempo real, notificaciones, automatizaciones y bitácora lo consumen.
4. **Una sola API.** Un router tRPC sirve a los tres clientes. No hay Server Actions ni endpoints REST paralelos. Excepciones, que no son API de dominio: rutas de Better Auth (solo las permitidas, sección 9), `/api/health`, desde F3 subida y descarga de adjuntos, y el buzón de desarrollo `/dev/buzon`, que no existe en el build de producción.
5. **Identificadores dictables.** Las tablas usan UUID v7; las personas y los asistentes usan la clave `FOC-42`.
6. **Bun donde aporta, Node donde se exige.** Bun es gestor de paquetes, runner, linter, formateador, test runner, runtime del worker y compilador del CLI. Node solo ejecuta la web, porque Next.js no da soporte oficial a otro runtime.
7. **Nada se afirma sin prueba.** Cada decisión cita el spike o la verificación que la respalda (sección 17). Lo que viene de la documentación anterior y nunca se verificó está marcado como hipótesis (sección 16).

## 2. Estructura del monorepo

Bun workspaces con un solo `bun.lock`.

```
foco/
├─ apps/
│  ├─ web/                  Next.js (App Router), output standalone, solo HTTP
│  │  ├─ src/app/           rutas y layouts; api/auth/[...all] monta Better Auth y api/trpc/[trpc] el router
│  │  ├─ src/proxy.ts       protección de rutas (sin cookie de sesión → /entrar?volver=)
│  │  ├─ src/server/        servicios del proceso: base, Better Auth, emails y API, en la primera petición
│  │  ├─ src/components/    ui/ (shadcn y propios: botón, campo) y <área>/ (Foco: account/…)
│  │  ├─ e2e/               Playwright contra el build (`bun run test:e2e`, D35)
│  │  ├─ src/styles/        tokens.css: variables del sistema de diseño (desde F0)
│  │  └─ messages/es.json   todos los textos de la interfaz (next-intl)
│  └─ worker/               servicio Bun: WebSocket, listener de eventos, jobs
│     ├─ realtime/          Bun.serve, canales, presencia
│     ├─ listener.ts        LISTEN foco_events → reenvío y encolado
│     └─ jobs/              notificaciones, automatizaciones, foco, recurrencias, purga
├─ packages/
│  ├─ core/                 dominio: esquema Drizzle, Zod, Better Auth, tokens, can(), casos de uso, eventos;
│  │                        `@foco/core/account-forms`: esquemas de los formularios de cuenta, sin código de servidor
│  ├─ api/                  router tRPC (procedimientos que llaman a core) y sus tipos
│  ├─ cli/                  binario foco (commander + Ink) y foco mcp
│  └─ email/                plantillas React Email
├─ docker/                  Dockerfiles: dev, web, worker
├─ scripts/                 smoke-cli.sh, seed, restore.sh, check-contrast
├─ compose.dev.yml          desarrollo: dev + postgres
├─ compose.coolify.yml      producción: migrate + web + worker
├─ bunfig.toml              [lint], [fmt], [test]
└─ docs/
```

`packages/api` existe aparte de `apps/web` para que `packages/cli` y `apps/worker` importen los tipos del router sin depender de Next. La instancia de Better Auth se construye en `core/src/auth/better-auth.ts` y la usan la web (sus rutas; `proxy.ts` solo mira si hay cookie de sesión) y el worker (validación de la sesión en el handshake del WebSocket). Web y worker importan de `core` esa instancia y casos de uso (el worker, los de tiempo real y jobs); ninguno llama a `can()` directamente. No hay paquete de UI compartido: solo la web tiene interfaz.

## 3. Runtimes y contenedores

| Pieza | Runtime | Cómo se construye | Cómo corre |
|---|---|---|---|
| Web | Node (LTS) | `bun run build` → `next build`, `output: 'standalone'` | `node apps/web/server.js` en imagen `node` slim |
| Worker | Bun | `bun build --target=bun` a un solo archivo | `bun run dist/worker.js` (JIT, no AOT: el AOT fue más lento en caliente, S2) |
| Migraciones | Bun | — | servicio de un solo uso `migrate` antes de web y worker |
| CLI `foco` | binario nativo | `bun build --compile --aot` en CI, un job por sistema operativo (el AOT no compila para otro sistema, S1) | ejecutable sin runtime instalado |
| Desarrollo | Node + Bun | `docker/dev.Dockerfile` | contenedor `dev` (uid 1000) junto a Postgres; todo comando corre dentro (pasos en el README) |
| Tests | Bun | — | `bun test` en el contenedor `dev`; E2E en un servicio `e2e` de `compose.dev.yml` (imagen oficial de Playwright más Bun), lanzado desde el equipo con `docker compose … run e2e` ([README](../README.md#comandos)) |

## 4. Stack y versiones

Versiones verificadas en npm el 2026-12-20 desde el contenedor de desarrollo. **Esta tabla es la única fuente de versiones**: ningún otro documento las repite. Al actualizar una dependencia mayor se actualiza la fila y, si cambia una decisión, la sección 15.

### Base

| Necesidad | Elección | Versión | Alternativas | Por qué |
|---|---|---|---|---|
| Runtime web | Node LTS | 26.x | Bun | Next.js solo garantiza Node. |
| Runtime de herramientas, worker y CLI | Bun | 1.5.x | Node | Instalación, tests, lint, formato y compilación en una herramienta; WebSocket nativo; binario AOT (D3). |
| Lenguaje | TypeScript estricto | 7.1.x | — | Compilador nativo; Next lo acepta para su typecheck (S3). |
| Framework web | Next.js (App Router), sin servidor custom | 16.5.x | React Router, Vite + Hono | Conocido por el autor; el servidor custom queda fuera de `standalone` (D2). |
| UI | React | 19.3.x | — | La de Next. |
| Validación | Zod | 4.6.x | Valibot | tRPC, formularios y SDK de MCP lo aceptan. |
| Base de datos | PostgreSQL | 19 | — | Full-text, `LISTEN/NOTIFY`, JSONB, CTE recursivas; misma versión que PGlite (S5). |
| ORM | Drizzle ORM + drizzle-kit, driver `pg` | 0.45.x / 0.31.x | Prisma 7, Kysely | Esquema en TypeScript dentro de `core`, SQL tipado, funciona con PGlite y con Bun (S2, S5). |
| Fechas | `Temporal` nativo; `temporal-polyfill` solo en navegadores sin él | polyfill 1.0.x | date-fns, Luxon | Nativo en Node 26, Bun 1.5 y el binario AOT (S6). Safari/iOS aún no lo trae. |
| Orden de tarjetas | `fractional-indexing` | 4.0.x | reindexar enteros | Mover una tarjeta escribe una sola fila. |

### API y datos en el cliente

| Necesidad | Elección | Versión | Alternativas | Por qué |
|---|---|---|---|---|
| API tipada | tRPC | 11.37.x | oRPC | Tipos de extremo a extremo sin generar código; su cliente funciona dentro del binario AOT (S1); integración oficial con TanStack Query. |
| Estado de servidor | TanStack Query (vía tRPC) | 5.108.x | SWR | Caché, invalidación por eventos y actualizaciones optimistas. |
| Estado local | Zustand | 5.1.x | Context | Solo estado transversal (tablero activo, panel, sesión de foco). |
| Estado en URL | `nuqs` | 2.10.x | parseo manual | Filtros y orden de la lista, tipados y compartibles. |

### Identidad y permisos

| Necesidad | Elección | Versión | Alternativas | Por qué |
|---|---|---|---|---|
| Cuentas, sesiones, workspaces, invitaciones | Better Auth + plugin `organization`, adaptador Drizzle | 1.7.x | Auth.js (la v5 nunca salió de beta), Clerk (SaaS) | Todo en Postgres, sin servicios externos; sesión validable desde el worker en Bun (S3). CLI de esquema: `npx auth` (el paquete `@better-auth/cli` está deprecado). |
| Tokens personales | Tabla propia `api_tokens` con hash SHA-256 | — | JWT | Revocación inmediata y scopes propios (D10). |
| Límite de tasa | Limitador de Better Auth para `/api/auth/*`; `rate-limiter-flexible` en memoria para tokens y sockets | — / 11.9.x | Redis | Un proceso por servicio; suficiente para uso personal (D19). |

### Tiempo real y jobs (worker)

| Necesidad | Elección | Versión | Alternativas | Por qué |
|---|---|---|---|---|
| WebSocket servidor | `Bun.serve` nativo | (Bun) | `ws` | Sin dependencia; p95 de 5,2 ms de la base al socket (S2). |
| WebSocket cliente | `WebSocket` nativo + hook de reconexión propio | — | partysocket | Unas 40 líneas. |
| Pub/sub | `LISTEN/NOTIFY` de Postgres | — | Redis | Ya está en la base (D8). |
| Cola y cron | pg-boss (con su peer obligatorio `@opentelemetry/api` 1.10.x, declarado en `core` para que la imagen del worker, sin peers opcionales, lo incluya) | 12.43.x | BullMQ | Vive en Postgres; soporta Bun oficialmente (S2). |
| Recurrencias (F4) | `rrule-temporal`; `rrule` como salida | 2.3.x / 2.8.x | propia | Se fija en F4 con pruebas de cambio de horario. |
| Expresiones cron (F4) | `cron-parser` | 5.11.x | propia | Valida y calcula la siguiente ejecución con zona horaria. |

### Interfaz web

| Necesidad | Elección | Versión | Alternativas | Por qué |
|---|---|---|---|---|
| Estilos | Tailwind CSS | 4.3.x | CSS Modules | Tokens como variables CSS; tema por clase. |
| Componentes | shadcn/ui (Radix) | — (código copiado) | Mantine | Accesible por defecto, código propio. |
| Iconos | `lucide-react` | 1.94.x | Phosphor | SVG consistentes. |
| Tema | `next-themes` | 0.4.x | propio | Evita el parpadeo del modo oscuro. |
| Textos | `next-intl` con un solo idioma `es` | 4.17.x | react-i18next | Ningún texto en componentes (D14). |
| Arrastre | `@atlaskit/pragmatic-drag-and-drop` + `-auto-scroll` | 4.0.x (auto-scroll 3.2.x) | dnd-kit | Arrastre nativo del navegador, táctil sin sensores propios (D13). |
| Movimiento | `motion` (solo animaciones de layout) | 15.0.x | CSS | Recolocar una tarjeta movida por otra persona. |
| Tablas | TanStack Table + TanStack Virtual | 9.3.x / 3.15.x | propia | Lista, campos personalizados y gantt virtualizados. |
| Formularios | react-hook-form + `@hookform/resolvers` (Zod) | 7.94.x / 7.0.x | TanStack Form | Integración con shadcn y los esquemas de `core`. |
| Markdown | `react-markdown` + `remark-gfm` + `rehype-sanitize` | 10.1.x / 4.0.x / 6.0.x | Tiptap | Markdown plano según el PRD; sanitizado. |
| Toasts y paleta | `sonner`, `cmdk` | 2.0.x / 1.1.x | — | Vienen con shadcn. |
| Gráficas | chart.js + `react-chartjs-2` | 4.6.x / 6.0.x | Recharts | Preferencia del autor; colores leídos de los tokens. |
| Calendario (F4) | FullCalendar React | 7.2.x | react-big-calendar | Mes, semana y arrastre. |
| Gantt (F4) | SVG propio | — | frappe-gantt | Control total del arrastre y del tiempo real. |

### CLI y MCP

| Necesidad | Elección | Versión | Alternativas | Por qué |
|---|---|---|---|---|
| Comandos | commander | 15.1.x | citty | Grupos y flags; funciona en AOT (S1). |
| Preguntas interactivas | `@clack/prompts` | 1.9.x | inquirer | Pequeña, cancelación resuelta. |
| Tablero en vivo y cuenta atrás | Ink | 8.0.x | log-update | React en la terminal; funciona en AOT con `--external react-devtools-core` (S1). |
| Notificación del sistema | Módulo propio (`notify-send`, `osascript`, toast de PowerShell vía `Bun.spawn`) | — | node-notifier | node-notifier depende de binarios en `vendor/` que no viajan en el ejecutable (S1). |
| Rutas de configuración | `env-paths` | 4.0.x | conf | Sin dependencias nativas. |
| Servidor MCP | `@modelcontextprotocol/sdk` (`McpServer`, stdio) | 1.32.x | SDK 2 (no estable) | Estable; responde dentro del binario AOT (S1). |
| Compilación | `bun build --compile --aot` | (Bun) | Node SEA | 89 MB, arranque de 35 ms (S1). |

### Email, archivos y búsqueda

| Necesidad | Elección | Versión | Alternativas | Por qué |
|---|---|---|---|---|
| Envío | Resend + React Email | 6.50.x / 1.0.x | SMTP | Desde F0 (verificación e invitaciones). Con `FOCO_ENV=test`, o en `development` sin `RESEND_API_KEY`, los emails se guardan en un buzón local (D30, D32). |
| Adjuntos (F3) | Volumen del servidor detrás de una interfaz `Storage` de `core` | — | S3 | Gratis y sin cuentas; adaptador S3 en F5. |
| Tipo real de archivo | `file-type` | 22.4.x | extensión | Lee los primeros bytes. |
| Búsqueda (F3) | `tsvector` + índice GIN | — | Meilisearch | Los filtros de permisos van en la misma consulta. |

### Calidad y operación

| Necesidad | Elección | Versión | Alternativas | Por qué |
|---|---|---|---|---|
| Lint | `bun lint` (reglas jsx-a11y, react, nextjs, typescript) | (Bun) | Biome 2.6.x como salida | Cubre accesibilidad, hooks, Next y texto literal en JSX (S4, D16). |
| Formato | `bun fmt` (estilo Prettier) | (Bun) | Biome | `--check` en CI, `--staged` en el hook (S4). |
| Tests | `bun test` | (Bun) | Vitest 5.1.x como salida | El outbox con PGlite pasa en ambos (S5, D17). |
| Base en tests | PGlite | 0.6.x (= PostgreSQL 19.0) | Postgres real para todo | Postgres real en WebAssembly, con plpgsql y `LISTEN/NOTIFY`. |
| Integración real | Postgres 19 del servicio `postgres` de compose (en CI, el mismo compose, con `scripts/ci.sh`), con una base efímera por archivo de test | — | Testcontainers | pg-boss y worker contra Postgres real. Testcontainers necesitaría el socket de Docker dentro de `dev`, que equivale a root en el equipo (D29). |
| Propiedades | fast-check | 5.0.x | — | Permisos, orden, foco, reglas. |
| E2E | Playwright + `@axe-core/playwright` + Lighthouse CI (`@lhci/cli`) | 1.66.x / 4.14.x / 0.18.x | Cypress | Emulación táctil y accesibilidad. |
| Hooks de git | lefthook | 2.3.x | husky | `bun lint --staged` y `bun fmt --staged`. |
| Secretos | gitleaks (binario verificado en la imagen `dev`, que usan los hooks y la CI) | 8.30.x | — | Detecta `foco_pat_` en commits y grabaciones. |
| Logs | pino | 10.4.x | winston | JSON estructurado; funciona en Bun. |
| Errores | Sentry (opcional) | 11.28.x | — | Se activa con `SENTRY_DSN`. |
| Despliegue | Coolify en el VPS, Docker Compose desde GitHub | — | Railway, Fly | Fijo por decisión del autor. |

## 5. Modelo de datos

snake_case, claves primarias UUID v7 salvo indicación. El esquema vive en `packages/core/src/db/schema/`.

**Identidad y acceso**
- `user`, `session`, `account`, `verification`: tablas de Better Auth. `user` se extiende con `handle` (único, `^[a-z0-9_]{3,30}$`) y `timezone` (IANA, detectada en el registro, editable).
- `organization` (el workspace): se extiende con `key` (único, `^[A-Z]{2,5}$`, inmutable), `next_task_number` (entero) y `settings` (JSONB).
- `member`: `role ∈ owner|admin|member|guest`. **Índice único parcial `(organization_id) WHERE role = 'owner'`**: nunca dos owners. **Triggers de restricción diferidos `member_owner_required` y `organization_owner_required`**: al confirmar, todo workspace que sigue existiendo y perdió a su owner (rol cambiado o membresía borrada), o que se acaba de crear, tiene uno; así nunca hay cero, y una transferencia puede pasar por un instante sin owner dentro de su transacción.
- `invitation`: se extiende con `grant` (JSONB nullable: `{ resourceType: 'project'|'task', resourceId, level }`).
- `grants`: `user_id`, `workspace_id`, `resource_type` (`project|task`), `resource_id`, `level` (`view|comment|edit`), `granted_by`, `created_at`. Único `(user_id, resource_type, resource_id)`. Existe desde F0; la interfaz para compartir llega en F3. La vista `grant_targets` (`resource_type`, `resource_id`, `workspace_id`) da el workspace de cada recurso al que puede apuntar un grant; `core` la consulta al invitar y al aceptar. Hasta F1 está vacía y F1 la define sobre `projects` y `tasks`.
- `api_tokens`: `user_id`, `name`, `token_hash`, `prefix`, `scopes` (array de `read|write|pomodoro`), `expires_at`, `last_used_at`, `revoked_at`. **Sin `workspace_id`**: el token es de la cuenta (D10).

**Trabajo**
- `projects`: `workspace_id`, `name`, `slug`, `color`, `archived_at`. No se borran (solo se archivan) salvo al borrar el workspace.
- `folders`: `project_id`, `name`, `position`. Solo se borran vacías.
- `boards`: `workspace_id`, `project_id`, `folder_id` (nullable), `name`, `slug`, `position`. Solo se borran sin tareas (incluidas las de la papelera).
- `columns`: `board_id`, `name`, `category` (`not_started|active|done|closed`), `color`, `position`.
- `tasks`: `workspace_id`, `number` (único `(workspace_id, number)`), `board_id`, `column_id`, `parent_id` (nullable; **`CHECK` por trigger, un solo nivel: el padre no puede tener padre y una tarea con subtareas no puede pasar a tener padre**), `title`, `description_md`, `priority` (`none|low|medium|high|urgent`), `start_date` (date), `start_time` (time, nullable), `due_date` (date), `due_time` (time, nullable), `estimate_minutes`, `position`, `created_by`, `completed_at`, `deleted_at`, `is_template` (F4), `search_vector` (F3). Las fechas no llevan zona: se interpretan en la de la cuenta que mira (ver "Fechas" abajo).
- `task_assignees`, `task_watchers` (F3), `tags` (nombre único por workspace sin distinguir mayúsculas), `task_tags` (con `workspace_id`), `checklists`, `checklist_items`.
- **Jerarquía en la base (D42):** claves foráneas compuestas impiden un tablero en una carpeta de otro proyecto o en un proyecto de otro workspace, una tarea en un tablero de otro workspace o en una columna de otro tablero, y un tag de otro workspace en una tarea; `tasks_parent_same_board_fk` (`parent_id`, `board_id`), diferida, deja cada subtarea en el tablero de su padre. `column_id` solo es nulo en la papelera: borrar una columna con tareas vivas falla, y las de la papelera quedan sin columna (al restaurarse, a la primera). El id de una tarea es inmutable. Las columnas `position` usan la collation `C`.
- F3: `comments` (con `parent_id` para hilos), `mentions`, `attachments`, `notifications`, `notification_prefs`.
- F4: `custom_field_defs`, `custom_field_values`, `task_dependencies` (`type ∈ blocks|relates_to|duplicates`; `blocked_by` es la lectura inversa de `blocks`), `automations`, `automation_runs`, `recurrences`.

**Fechas.** "Hoy", "esta semana" (de lunes a domingo), "vencida" y los días de las estadísticas se calculan **en el servidor** con la zona de la cuenta del actor, para que web, CLI y MCP coincidan. Una tarea sin hora vence al terminar su día; con hora, en ese instante de la zona de quien mira. Los avisos de vencimiento próximo (F4) usan la zona de cada destinatario.

**Eventos**
- `events`: `id` (UUID v7), `seq` (bigint identity, orden de inserción), `workspace_id` (FK con `ON DELETE CASCADE`; nulo solo en los eventos de ámbito de cuenta, que van por el canal `user:` de `actor_id`: sesiones de foco sin tarea y descansos (`pomodoro.*`), y `workspace.deleted`; un `CHECK` lo limita a esos tipos), `project_id`, `board_id`, `task_id` (**sin FK**, D12), `type`, `actor_id`, `actor_client` (`web|cli|mcp|system|automation`), `token_id` (nullable), `client_label` (nullable, máx. 40 caracteres, por ejemplo el nombre de cliente MCP), `payload` (JSONB, incluye el título de la tarea), `created_at`. Solo inserción: unos triggers impiden modificarlos, borrarlos (salvo en cascada con su workspace) y vaciar `events` o `event_outbox` con `TRUNCATE`. `project_id` y `board_id` son los del momento del evento: una transferencia emite su evento con origen y destino.
- `event_outbox`: `event_id` (PK, FK a `events` con `ON DELETE CASCADE`). El trigger de `events` inserta la fila en la misma transacción; el worker la borra cuando ya entregó y encoló el evento (§7).
- Borrar un workspace borra en cascada sus eventos. El caso de uso inserta después, en la misma transacción, un evento `workspace.deleted` con `workspace_id` nulo y en el payload solo `workspaceId`, `key` y los ids de quienes eran miembros: así el worker cierra sus suscripciones y avisa por `user:` sin conservar el historial borrado.

**Foco**
- `pomodoro_settings`: `user_id` (PK), `focus_minutes` (25), `short_break_minutes` (5), `long_break_minutes` (15), `long_break_every` (4), `auto_start_break`, `auto_start_focus`, `sound`.
- `pomodoro_sessions`: `user_id`, `workspace_id` (nullable; se rellena si hay tarea), `task_id` (nullable; `CHECK (kind = 'focus' OR task_id IS NULL)`), `kind` (`focus|break`), `planned_minutes`, `started_at`, `ended_at`, `status` (`running|paused|completed|abandoned`), `actor_client`, `cycle_index`, `timer_generation` (entero; sube en cada pausa y reanudación). Índice único parcial `(user_id) WHERE status IN ('running','paused')`.
- `pomodoro_pauses`: `session_id`, `paused_at`, `resumed_at`; `CHECK (resumed_at IS NULL OR resumed_at >= paused_at)` y, entre filas, `EXCLUDE USING gist (session_id WITH =, tstzrange(paused_at, resumed_at, '[)') WITH &&)` (extensión `btree_gist`; un `resumed_at` nulo es un rango abierto), así dos pausas de una sesión no se solapan ni hay dos abiertas.

**Preferencias de notificación por defecto:** email activado para `mention` y `assignment`; desactivado para el resto. Los emails de cuenta (verificación, invitación, transferencia de propiedad) no pasan por preferencias.

## 6. Permisos

Una función en `core`, que **solo llaman los casos de uso de `core`**:

```ts
type Action =
  | 'workspace.read'      // nombre, clave y avatar del workspace: cualquier membresía
  | 'workspace.subscribe' // canal ws:<id> y listados de todo el workspace: owner, admin y member
  | 'workspace.manage' | 'workspace.delete' | 'workspace.transfer'
  | 'workspace.activity'  // bitácora del workspace: owner, admin y member
  | 'members.list'        // nombre, handle y avatar de todo el workspace: owner, admin y member
  | 'members.manage'      // emails, roles, invitaciones, grants: owner y admin
  | 'structure.create'    // crear y renombrar proyectos, carpetas, tableros y tags: owner, admin y member
  | 'structure.manage'    // columnas, archivar proyectos, borrar tableros y carpetas vacíos: owner y admin
  | 'project.read' | 'project.write'
  | 'task.read' | 'task.comment' | 'task.write' | 'task.purge'
  | 'resource.people'     // personas con acceso a un recurso (asignar y mencionar): quien puede leerlo
  | 'comment.moderate'    // borrar comentarios ajenos: owner y admin
  | 'automation.manage'   // owner y admin
  | 'tokens.manage'       // crear y revocar tokens propios: solo por sesión web
  | 'pomodoro.use';

type Actor =
  | { via: 'session'; userId: string; activeWorkspaceId: string | null }
  | { via: 'token'; userId: string; activeWorkspaceId: string | null; scopes: Scope[]; tokenId: string; client: 'cli' | 'mcp'; clientLabel?: string }
  | { via: 'system' }
  | { via: 'automation'; userId: string; workspaceId: string; automationId: string };

function can(tx: Tx, actor: Actor, action: Action, resource: ResolvedResource): Promise<boolean>;
```

- `core` resuelve el recurso desde la base (incluidos tarea padre, proyecto y workspace) antes de llamar a `can`. Nunca se confía en ids que manda el cliente para deducir el workspace. **La membresía se busca en el workspace del recurso**, no en el activo (PRD §5): el workspace activo solo decide dónde se crea y qué abarcan los listados.
- Con `via: 'token'` se filtra primero por scopes: `*.read`, `members.list`, `resource.people`, `workspace.subscribe` y `workspace.activity` → `read`; `task.write`, `task.comment`, `project.write`, `structure.create` → `write`; `pomodoro.use` → `pomodoro`. `*.manage`, `workspace.delete`, `workspace.transfer`, `task.purge`, `comment.moderate`, `automation.manage` y `tokens.manage` → **nunca**. Ligar una sesión de foco a una tarea exige además `task.read` (scope `read`). Después se aplican membresía y grants (PRD §5).
- Un guest con grant `edit` de proyecto tiene `task.write` en sus tareas, pero no `structure.*`; puede transferir solo entre tableros de ese proyecto (transferir exige `task.write` en origen y destino).
- `system` salta `can` pero queda registrado en `actor_client`. `automation` pasa por `can` con los permisos de quien creó la regla en el momento de ejecutarla.
- Sin acceso, los casos de uso lanzan `NotFound`, nunca `Forbidden`, para no revelar que el recurso existe. `Forbidden` solo cuando el actor ya puede leer el recurso pero no la acción. Esto incluye los recursos **destino** (columna, tablero, padre, asignado): un destino ajeno responde `NotFound`.
- `can` consulta la base en cada llamada: quitar una membresía o un grant surte efecto en la siguiente petición; los sockets, según §8.

## 7. Eventos de dominio

1. Cada caso de uso de `core` recibe una transacción, aplica el cambio, inserta en `events` y devuelve. Las conexiones de `core` fijan `transaction_timeout = 30s`: una transacción más larga se aborta, lo que acota cuánto puede tardar en confirmarse un evento (§8, reconexión).
2. Un trigger `AFTER INSERT` sobre `events` inserta su fila en `event_outbox` y ejecuta `pg_notify('foco_events', seq)`, que Postgres entrega tras el commit y nunca tras un rollback (S5). El `NOTIFY` solo lleva el `seq`: no transporta el evento, así que su límite de 8.000 bytes no afecta al tamaño de los eventos.
3. El worker mantiene `LISTEN foco_events` (con `listen` de `core`, que reconecta solo); cada `NOTIFY` solo **despierta** al consumidor del outbox (punto 5). Nada se entrega ni se encola fuera de ese consumidor.
4. El consumidor encola `event.process` en pg-boss, que evalúa notificaciones y automatizaciones. Profundidad máxima de cadena: 5. Sondeo de la cola ajustado a 1 s para que las notificaciones lleguen rápido. La cola vive en `core` (`createJobs`; encola con la conexión de la transacción del outbox mediante `fromDrizzle`), y el worker solo la arranca. Hasta F3 el job relee y valida el evento sin más efectos.
5. **Consumidor único del outbox.** Postgres no vuelve a entregar un `NOTIFY` perdido (worker reiniciándose, conexión `LISTEN` caída), así que la garantía es `event_outbox`. El consumidor se ejecuta al recibir un `NOTIFY`, al arrancar, al recuperar la conexión `LISTEN` y cada 30 s. En cada pasada toma filas en orden de `seq` (`FOR UPDATE SKIP LOCKED`, lotes de 500) y, por cada una, carga el evento y lo valida con el esquema de `core`, aplica sus efectos de acceso (recomprobar suscripciones, §8), lo entrega a tiempo real, encola `event.process` y borra la fila, todo en una transacción (pg-boss acepta la conexión de la transacción). Sin ventana de tiempo ni de distancia: un evento pendiente se entrega aunque sea antiguo, y se encola una sola vez porque solo se encola al borrar su fila. Si la transacción falla tras entregar a tiempo real, el evento se reentrega y el cliente lo descarta por id (D23).
6. La bitácora es una consulta sobre `events` con paginación por cursor (`seq`). Permisos: la del workspace exige `workspace.activity`; la de un proyecto o tarea, `project.read` o `task.read` sobre el recurso **actual**. Los eventos de tareas purgadas solo se muestran a quien tiene `workspace.activity`; a un guest, nunca.

Los disparadores por tiempo (vencimiento próximo, cron, recurrencias, autocompletar sesiones de foco, purga de papelera) son jobs de pg-boss que crean eventos del tipo de su dominio con actor `system` (por ejemplo, autocompletar una sesión de foco emite un `pomodoro.*`, que puede tener `workspace_id` nulo; nunca un tipo `system.*`), y entran por el mismo camino.

## 8. Tiempo real

El worker no decide permisos: llama a casos de uso de `core` (`realtime.authorizeSubscription`, `realtime.recheckSubscriptions`), que usan `can`.

**Protocolo** (JSON validado con Zod en ambos lados; mensajes de texto de 64 KB como máximo; un marco binario o un tipo desconocido cierran el socket):
- Cliente → worker: `{ t: 'auth', token }` (solo sockets sin cookie, como primer mensaje), `{ t: 'sub', channel, since?, sinceAt? }` (`since`, el id del último evento recibido en ese canal; `sinceAt`, su `created_at`; el cliente los envía juntos en toda reconexión en la que haya recibido algún evento de ese canal), `{ t: 'unsub', channel }`, `{ t: 'presence', channel, state }`, `{ t: 'ping' }`.
- Worker → cliente: `{ t: 'ready' }`, `{ t: 'subscribed', channel }`, `{ t: 'unsubscribed', channel, reason: 'access_lost' }`, `{ t: 'event', channel, event }`, `{ t: 'presence', channel, users }`, `{ t: 'pong' }`, `{ t: 'resync', channel }`, `{ t: 'error', code, channel? }` con `code ∈ not_found|rate_limited|invalid`.

**Canales y la acción que exigen** (comprobada al suscribirse y al recomprobar):

| Canal | Acción | Quién puede |
|---|---|---|
| `ws:<workspaceId>` | `workspace.subscribe` | owner, admin y member; **nunca un guest** |
| `project:<projectId>` | `project.read` | roles + guests con grant de proyecto |
| `board:<boardId>` | `project.read` del proyecto del tablero | igual |
| `task:<taskId>` | `task.read` | roles + guests con grant de proyecto o de esa tarea |
| `user:<userId>` | el propio `userId`; con token, scope `read` o `pomodoro`. Cada evento del canal se filtra además por tipo en `core` (en vivo y al reconectar): los de foco exigen `pomodoro` o `read`; los de notificaciones y del resto, `read` | solo su dueño |

Un evento solo se reenvía por los canales que lo contienen (por sus `workspace_id`, `project_id`, `board_id` y `task_id`). `workspace.deleted` se envía por `user:<id>` a cada cuenta de los ids de miembros que lleva su payload, en vivo y al reconectar, proyectado a `{ id, seq, createdAt, type, workspaceId, key }`: la lista de miembros es solo para enrutar y no sale del worker (el replay de `user:<id>` incluye los `workspace.deleted` cuyo payload contiene ese id). Los eventos `pomodoro.*` se reenvían además, siempre, por `user:<actor_id>`, en vivo y al reconectar, para que todas las sesiones de esa cuenta vean la misma sesión de foco aunque estén en otro workspace. Antes de enviarlos (también al reconectar) se redactan con la misma regla que las estadísticas (§11): si el destinatario no puede hoy `task.read` sobre la tarea, o es un token sin scope `read`, el evento va sin clave ni título de la tarea, solo con el temporizador. Por los canales de la tarea pasan por `realtime.filterRecipients` como cualquier otro. `task.transferred` lleva en el payload el origen (`fromProjectId`, `fromBoardId`) y se reenvía también por esos canales, en vivo y al reconectar, para que ambos tableros se actualicen. Cada destinatario pasa por `realtime.filterRecipients`: quien hoy puede leer la tarea recibe el evento completo; quien solo estaba suscrito al origen y ya no puede leerla recibe `{ id, seq, createdAt, type: 'task.left', taskId, boardId: fromBoardId }` (el `id`, el `seq` y el `createdAt` del evento de transferencia; toda proyección conserva estos tres campos del sobre, para que avance su cursor y descarte repeticiones), sin ningún dato del destino, para quitar la tarjeta.

**Autenticación del socket:** el upgrade solo se acepta en `WS_PATH`. Con cookie de sesión de Better Auth, el `Origin` debe ser `APP_URL`. Sin cookie (CLI `board watch`, `pomodoro start --wait`), el primer mensaje debe ser `auth` con un token en menos de 5 s; un `Origin` presente y distinto de `APP_URL` se rechaza igual. Al revocar una sesión o un token, el worker cierra sus sockets con el código 4001. La fuente de verdad son las tablas `session` (Better Auth borra la fila al revocar) y `api_tokens` (`revoked_at`); revocar no emite evento de dominio. Al borrarse una fila de `session` (cerrar sesión, revocarla, cambiar la contraseña), un trigger de la base hace `pg_notify('foco_credentials', <id>)` como aviso rápido (D39); para los tokens (F2), igual al fijar `revoked_at`, y como respaldo el worker revalida contra esas tablas todas las credenciales de sus sockets abiertos cada 30 s, al arrancar y al reconectar `LISTEN`: un aviso perdido retrasa el cierre como mucho 30 s. Lo mismo al caducar: cada socket guarda el instante de caducidad de su sesión o token y el worker lo cierra con 4001 en ese momento (y, por si el temporizador se retrasa, comprueba la caducidad antes de cada envío).

**Pérdida de acceso:** los eventos `member.removed`, `member.role_changed`, `grant.revoked`, `project.archived`, `task.transferred` y `workspace.deleted` hacen que el consumidor (§7) llame a `realtime.recheckSubscriptions` para las cuentas afectadas **antes** de entregar ningún evento posterior, y envíe `unsubscribed` por cada canal que ya no pueden leer. Al arrancar y al recuperar la conexión `LISTEN`, el worker recomprueba todas las suscripciones abiertas antes de reanudar la entrega, porque una revocación pudo confirmarse mientras no escuchaba. Como el orden de `seq` no es el de confirmación, esto no basta por sí solo: **antes de entregar cada evento**, el worker llama a `realtime.filterRecipients` (caso de uso de `core`, una consulta por evento para todos sus suscriptores) y solo lo envía a quien hoy puede leer su recurso. Se distinguen dos casos: si el destinatario perdió el acceso **al canal**, recibe `unsubscribed`; si solo no puede leer **la tarea del evento** (por ejemplo, salió de su proyecto compartido), sigue suscrito y recibe `task.left` o nada. Ningún evento posterior de ese canal llega a esa cuenta, aunque se haya confirmado tarde.

**Límites:** 50 canales por socket, 20 mensajes por segundo por socket, cierre tras 60 s sin `ping` (el cliente envía uno cada 25 s), reconexión del cliente con espera exponencial hasta 30 s.

**Presencia:** mapa en memoria `canal → (userId → estado)`; el `userId` sale del socket, nunca del mensaje. Se pierde al reiniciar el worker; es aceptable.

**Reconexión:** el cliente guarda el último evento recibido por canal (su id y su `created_at`) y al reconectar envía `sub` con `since` (el id) y `sinceAt` (el `created_at`, que el worker solo usa si el id ya no existe y nunca para leer eventos de otro canal). Como `seq` se asigna antes del commit, dos transacciones pueden confirmarse fuera de orden; pero ninguna transacción de `core` dura más de 30 s (`transaction_timeout`, §7), así que todo evento confirmado después del de `since` tiene `created_at` posterior a `created_at(since) − 30 s`. El worker reenvía los eventos del canal desde ese instante y el cliente descarta los `id` ya vistos (D23). Con 201 o más eventos pendientes responde `resync` y el cliente recarga los datos de ese canal. En `user:<id>`, si el `since` desapareció con la cascada de un workspace borrado, el worker no responde `resync` a secas: reenvía los `workspace.deleted` de esa cuenta desde `created_at` del `since` (que el cliente guarda junto al id) − 30 s y después `resync`, que recarga workspaces y membresías. Un `sub` sin `since` en una reconexión (el cliente no llegó a recibir ningún evento de ese canal) también produce `resync`. Un `since` que no existe o no pertenece al canal produce `resync`, nunca eventos de otro canal.

**Optimismo:** la web aplica el cambio localmente, envía la mutación y reconcilia con el evento que vuelve. Si falla, revierte con un toast.

## 9. Autenticación por cliente

| Cliente | Mecanismo | Actor resultante |
|---|---|---|
| Web | Cookie de sesión de Better Auth con `cookieCache` (`maxAge` 60 s); `auth.api.getSession` en el contexto de tRPC, leída al usarla (un fallo queda en el log con el `requestId`): las consultas aceptan la cookie cacheada y toda mutación de cuenta, workspace y personas la lee de la base. Las cookies que esa lectura renueve (la cacheada al caducar, la de sesión al extenderse) viajan en la respuesta de tRPC; la sesión se lee una vez por petición, aunque sea un lote. Las respuestas de tRPC llevan `Cache-Control: private, no-store` y no hay streaming (JSONL): pedirlo responde 406 sin ejecutar nada. El handshake del socket y los casos de uso de cuenta y de workspace (sesiones, contraseña, roles, propiedad) usan `getSession` con `query: { disableCookieCache: true }`, que lee la sesión de la base: una sesión revocada no abre sockets ni administra nada. | `{ via: 'session', userId, activeWorkspaceId: session.activeOrganizationId }` |
| CLI | `Authorization: Bearer foco_pat_…`, `X-Foco-Workspace: <clave>` y `X-Foco-Client: cli` | `{ via: 'token', …, client: 'cli' }` |
| MCP | Igual que el CLI (reusa su credencial) con `X-Foco-Client: mcp` y `X-Foco-Client-Label: <clientInfo.name del cliente MCP>` | `{ via: 'token', …, client: 'mcp', clientLabel }` |

- **Registro limitado:** un hook `before` de alta en Better Auth rechaza el registro de un email que no esté en `FOCO_SIGNUP_EMAILS` salvo que exista una invitación pendiente y no caducada para ese email; la respuesta es la misma en ambos casos. Crear un workspace solo se permite a cuentas cuyo email está en esa lista; lo comprueba el caso de uso `workspaces.create` de `core` (no un hook del plugin, que la escritura directa no pasa).
- **Rutas de Better Auth abiertas por HTTP:** las de cuenta y sesión; del plugin `organization`, **ninguna** (tampoco `set-active`, D38). Todas, incluida `accept-invitation`, se cierran con `disabledPaths`, calculado desde la lista de endpoints del plugin para que una ruta nueva nazca cerrada (D5). Toda mutación de workspaces, miembros, invitaciones y propiedad es un caso de uso de `core` que escribe **directamente** en las tablas del plugin (son parte del esquema de `core`) y emite su evento en la misma transacción (D21). `auth.api` queda para lo que no es dominio: cuenta, sesión, verificación y contraseña, que no emiten eventos de dominio (ESTANDARES §1.2).
- **Cliente de origen:** `X-Foco-Client` solo admite `cli` o `mcp` con token; cualquier otro valor (incluidos `system` y `automation`) se rechaza con 400. Con cookie siempre es `web`. `X-Foco-Client-Label` se recorta a 40 caracteres imprimibles y solo se muestra como texto ("Angel, vía Claude Code").
- **Tokens personales:** `crypto.randomBytes(32)` con prefijo `foco_pat_`. Se guarda el hash SHA-256 y el prefijo visible; el valor en claro solo se muestra al crearlo. Comparación en tiempo constante. Un `X-Foco-Workspace` de un workspace sin membresía responde `NOT_FOUND`.
- **Origen de las mutaciones:** una petición tRPC que no es `GET` y lleva la cookie de sesión solo se acepta con `Origin` igual al de `APP_URL`, como el socket (§8); sin cookie (el CLI con token) no se exige. `SameSite=Lax` frena a otro sitio, pero no a otro origen del mismo sitio. `/list-sessions` responde sin el token de cada sesión. Los nombres de cuenta siguen la regla de los de workspace: una línea, sin controles ni marcas de dirección.
- **Límites de tasa (D19):** limitador de Better Auth por IP en `/api/auth/*`; `rate-limiter-flexible` por email en el inicio de sesión (hook `before`), por sesión (600 procedimientos por minuto, D51) y por token en tRPC, por IP para tokens inválidos y por socket en el worker.
  - Por IP (de `x-forwarded-for`, que pone el proxy de Coolify): 10 intentos de entrada o de registro por minuto, un reenvío de verificación o una petición de recuperación por minuto, 30 consultas de disponibilidad de handle por minuto y 100 peticiones por minuto en el resto de `/api/auth/*`. Por email: 10 intentos de entrada cada 15 minutos, vengan de la IP que vengan. Los valores viven en `RATE_LIMITS` de `core/src/auth/better-auth.ts`.
- **Contraseñas:** de 12 a 128 caracteres, contadas como caracteres y no como unidades UTF-16. Se rechazan las formadas solo por raíces comunes de las filtraciones (en inglés y en español), también con sustituciones como `p4ssw0rd`, más dígitos y símbolos; las repeticiones, los tramos del teclado y las que contienen el handle o el email. La comprobación es local (`password-policy.ts`): ni la contraseña ni su hash salen del servidor, así que no se usa el plugin `haveibeenpwned`. Se aplica al registrarse, al restablecer y al cambiar la contraseña.
- **Alta sin enumeración:** con `requireEmailVerification`, un email ya registrado recibe un alta simulada; el registro limitado reutiliza ese camino (el hook lanza 403 y Better Auth responde con la simulada). Un hook `after` sustituye la respuesta de cualquier alta correcta por el mismo acuse `{ "status": true }`, sin id, fechas ni datos de la cuenta. Un handle ocupado responde 400 exista o no el email. Los emails de cuenta no se esperan (`advanced.backgroundTasks`), para que el tiempo de respuesta no delate la cuenta. Los emails de `user` e `invitation` se guardan en minúsculas, lo que exige un `CHECK`.
- **Workspace activo (D38):** lo cambia `setActiveWorkspace` de `core` (por tRPC, `session.setActive`) en una sola sentencia: solo en la sesión de quien llama, solo a un workspace del que es miembro (la membresía se bloquea con `FOR SHARE`, así que quitarla espera o gana antes) y, con `expected`, solo si el activo sigue siendo el que vio la página. Un fallo no toca el activo: 404 a un workspace sin membresía y 409 (`active_changed`) si otra pestaña lo cambió. La API **lee siempre el activo de la base** (`activeWorkspaceOf`), también cuando la identidad sale de la cookie cacheada: una respuesta antigua que deje una cookie cacheada con otro activo no cambia nada (H4). Crear un workspace no toca la sesión; la web lo activa después. El inicio tras entrar lo activa con `expected`; abrir los ajustes de un workspace, sin condición, y los enlaces a Mis tareas esperan a que termine.
- **Alta y buzón (D31):** una cookie por email (`foco_signup_<hash del email>`, ruta `/api/auth`, 24 h) con la prueba del alta. La prueba se elige antes de crear nada y es la misma en el alta real y en la simulada: la que el navegador ya tenga para ese email; si no, la que propone el formulario en la cabecera `x-foco-signup-proof` (una por navegador, guardada en `localStorage`, para que dos envíos solapados, aunque sean de pestañas distintas, no se pisen); si no, una nueva. Un alta sin petición (`auth.api`) se rechaza. Si dos altas del mismo email se cruzan y una pierde al insertar, responde el mismo acuse. `beforeEmailVerification` la compara con el hash de la credencial y, si no coincide, anula la contraseña del alta con una escritura condicionada a que la credencial siga siendo la leída (un restablecimiento simultáneo gana). Si esa escritura falla, la verificación no ocurre. Desde el navegador del alta la prueba se borra en `afterEmailVerification`, cuando la verificación ya salió bien. El enlace del email lleva a la página `/verificar` de la web, que confirma con un botón: abrir el enlace no cambia nada. `/api/auth/verify-email` solo acepta peticiones con `Sec-Fetch-Site: same-origin`, la que hace el botón de la página: un escáner o una navegación desde otro sitio responden 403 sin verificar ni abrir sesión.
- **Cambio de contraseña y sesiones:** el trigger `account_password_changed` fija `password_changed_at` y borra las sesiones autenticadas hasta ese instante. El trigger `session_after_password_change` rechaza (SQLSTATE 28000) una sesión cuyo `authenticated_at` sea anterior; el inicio de sesión toma ese instante del reloj de la base antes de leer la contraseña, y `FOR SHARE` sobre la credencial serializa ambos. Así un inicio de sesión con la contraseña antigua que se cruce con un restablecimiento no deja sesión. `change-password` siempre pide `revokeOtherSessions`, para que quien la cambia siga dentro con una sesión nueva. Además `change-password` escribe el `password_changed_at` que leyó al comprobar la contraseña actual: si un restablecimiento llegó antes, el trigger rechaza la escritura (SQLSTATE 40001) y no se abre sesión con una credencial superada. Nombre (100) e imagen (2048) tienen longitud máxima, porque viajan en la cookie de sesión cacheada.
- **Verificación y sesión:** sin verificar no hay sesión: entrar responde 403 y reenvía el enlace, como mucho uno por minuto y cuenta entre todas las vías. Abrir el enlace inicia sesión. Recuperar la contraseña cierra las demás sesiones (`revokeSessionsOnPasswordReset`); el enlace lleva a la página `/recuperar?token=…` de la web (no a la API) y, si el email está verificado, un hook `after` de `/reset-password` abre una sesión nueva y la ata a ese cambio: su `authenticated_at` pasa a ser el `password_changed_at` de la credencial solo si la contraseña sigue siendo la que escribió esa petición (con `FOR SHARE`). Si otro restablecimiento llegó antes, la sesión se borra y la respuesta lo dice (`superseded`); si llega después, su trigger la cierra. Ese paso espera como mucho 100 ms un bloqueo (menos que el `deadlock_timeout`), así que ante dos restablecimientos solapados cede él y no el otro. La respuesta no deja cookie cacheada. Sin verificar no se abre sesión: recuperar la contraseña no sustituye a la verificación. Las rutas de Better Auth que cambian la cuenta o la sesión (`update-user`, `change-password`, `revoke-*`…) comprueban la sesión en la base, sin la cookie cacheada. Handle y zona horaria (solo nombres IANA) se validan al registrarse y al editar la cuenta; la disponibilidad del handle se consulta sin sesión en `GET /api/auth/handle-available` (D36). Los mensajes de Better Auth llegan al log sin URLs, emails ni cadenas largas.
- **Invitaciones (D21):** aceptar una invitación es **una sola transacción** de `core`, como el resto de mutaciones de identidad: valida la invitación (pendiente, vigente y del email de la sesión), crea la membresía si no existía (si ya existe, la conserva sin tocar su rol), marca la invitación como aceptada, crea el grant si lo trae y emite el evento. No pasa por `auth.api.acceptInvitation`, porque Better Auth escribe con su propia conexión (H2) y la membresía quedaría sin su evento en la misma transacción. Si algo falla, no queda nada: ni membresía, ni grant, ni evento. Los grants se suman: aceptar no borra los anteriores, y sobre el mismo recurso queda el nivel más alto. Quitar una membresía sí borra todos los grants de esa cuenta en ese workspace, y quien deja de ser guest los pierde (D33). Invitar, reenviar y aceptar son casos de uso de `core` (D33).

## 10. CLI y MCP

Toda referencia a tarea acepta la clave (`FOC-42`) o el UUID. Toda salida acepta `--json` (por defecto cuando la salida no es una terminal). Variables `FOCO_TOKEN`, `FOCO_WORKSPACE` y `FOCO_URL` para scripting. La credencial se guarda en un archivo JSON con permisos 0600 en la ruta de configuración del sistema. Los textos de terceros se imprimen sin secuencias de control.

```
foco auth login|logout|whoami                                        F2
foco workspace list | use <clave>                                    F2
foco project list | create <nombre>                                  F2
foco folder list [--project]                                         F2
foco board list [--project] | show <tablero> | watch <tablero>       F2
foco task list [--mine] [--due today|week|overdue] [--column] [--board] [--project]   F2
foco task show <clave>                                               F2
foco task create --title … [--parent <clave>] [--board] [--column] [--priority] [--due <fecha>[T<hora>]] [--assign @h] [--tag]   F2
foco task update <clave> [--title] [--description] [--priority] [--start] [--due] [--estimate]   F2
foco task move <clave> --to <columna>                                F2
foco task transfer <clave> --board <tablero> [--column]              F2
foco task assign <clave> @handle | unassign <clave> @handle | done <clave>   F2
foco task tag <clave> [--add <tag>] [--remove <tag>]                 F2
foco task trash <clave> | restore <clave>                            F2
foco checklist add <clave> <título> | item add <clave> <checklist> <texto> | item toggle <clave> <ítem>   F2
foco pomodoro start [--task <clave>] [--minutes N] [--break] [--wait]   F2
foco pomodoro pause | resume | stop [--discard] | status [--watch]   F2
foco pomodoro stats [--day|--week] [--workspace] [--task] [--from] [--to] [--csv]   F2
foco pomodoro settings [--focus N] [--short N] [--long N] [--every N] [--auto-break on|off] [--auto-focus on|off] [--sound on|off]   F2
foco task show <clave> --activity                                    F3
foco comment list <clave> | add <clave> <texto>                      F3
foco search <consulta>                                               F4
foco notification list | read <id>                                   F4
foco task field <clave> <campo>=<valor>                              F4
foco task link <clave> --type blocks|blocked_by|relates_to|duplicates --to <clave> | unlink <clave> --to <clave>   F4
foco mcp                                                             F2
```

`stop` termina la sesión y cuenta los minutos reales; `stop --discard` la descarta. Códigos de salida: 0 bien, 1 error inesperado, 2 uso o configuración incorrectos, 3 no autenticado, 4 sin permiso o scope, 5 no encontrado.

**Tools MCP.** Los nombres de la tabla son los nombres reales, sin prefijo: el cliente MCP ya los agrupa bajo el servidor `foco`. Parámetros en inglés; descripciones en español. Toda tool acepta `workspace` opcional; si falta, usa el workspace activo. El contenido escrito por personas (títulos, descripciones, comentarios, nombres) va dentro de delimitadores que lo marcan como datos, con los delimitadores escapados si aparecen en el texto. Los logs van a stderr; stdout es solo JSON-RPC.

| Tool | Scope | Fase |
|---|---|---|
| `list_workspaces`, `list_projects`, `list_folders`, `list_boards`, `get_board`, `list_tasks`, `get_task` | `read` | F2 |
| `create_task` (con `parent` opcional), `update_task`, `move_task`, `transfer_task`, `trash_task`, `restore_task`, `set_assignees`, `set_tags`, `add_checklist`, `add_checklist_item`, `toggle_checklist_item` | `write` | F2 |
| `pomodoro_start` (con `task`, exige además `read`), `pomodoro_pause`, `pomodoro_resume`, `pomodoro_stop` (con `discard` opcional), `pomodoro_status`, `pomodoro_stats`, `pomodoro_settings_get`, `pomodoro_settings_update` | `pomodoro` | F2 |
| `list_comments` | `read` | F3 |
| `add_comment` | `write` | F3 |
| `search`, `list_notifications` | `read` | F4 |
| `mark_notification_read`, `set_custom_field`, `add_dependency` (con `type`), `remove_dependency` | `write` | F4 |

Total: 26 tools en F2, 28 en F3 y 34 en F4. No existe tool ni comando de purga, de archivo ni de administración.

## 11. Foco

- Tiempo transcurrido = `fin − started_at − Σ(fin_de_pausa − paused_at)`, donde `fin` es `ahora_servidor` mientras la sesión sigue abierta o `ended_at` al cerrarla, y `fin_de_pausa` es `resumed_at`, o `fin` si la pausa sigue abierta. Así una sesión pausada no suma tiempo, tampoco si se detiene en pausa. El cliente solo muestra: recibe `serverNow` con cada respuesta y corrige su desfase; nunca cuenta por su cuenta.
- Al iniciar se programa en pg-boss un job `pomodoro.complete` para el instante de fin. Pausar lo cancela; reanudar programa uno nuevo con otro id. Cada job lleva la `timer_generation` vigente al programarlo y solo completa la sesión con `UPDATE … WHERE status = 'running' AND timer_generation = <la del job>`, en la misma transacción que su evento: un job viejo que ya estaba en marcha al pausar no cierra la sesión reanudada. La documentación anterior usaba `singletonKey` para "reemplazar" el job; según la hipótesis H9, pg-boss descarta los duplicados en vez de reemplazarlos, y ese diseño perdería el autocompletado.
- Estados: `running ⇄ paused`; `running|paused → completed` (llega a cero o "Detener": cuenta los minutos reales) o `→ abandoned` ("Descartar"). Los descansos se pueden pausar y descartar igual. Con `auto_start_break`, completar un foco inicia el descanso; con `auto_start_focus`, terminar un descanso inicia el siguiente foco.
- Una sola sesión activa por cuenta, garantizada por el índice único parcial; dos `start` simultáneos dejan una sola sesión.
- Las estadísticas filtran solo por `user_id` del actor: cruzan todos sus workspaces y nunca aceptan otra cuenta en la entrada. Los minutos cuentan siempre, pero la clave y el título de una tarea solo se muestran si el actor aún tiene `task.read` sobre ella (y, con token, el scope `read`); si no, aparece como "Tarea sin acceso". El CSV neutraliza fórmulas (celdas que empiezan por `=`, `+`, `-`, `@`, tabulador o retorno van precedidas de `'`).

## 12. Adjuntos (F3)

- Interfaz `Storage` en `core`: `put`, `getStream`, `stat`, `delete`, `list`. Implementación local sobre el volumen `attachments`, montado en lectura y escritura en la web (subidas y descargas) y en el worker (limpieza y purga).
- Subida en una sola petición `POST` por streaming, con límite de 25 MB que corta el stream al superarlo. Tipo real por los primeros bytes; SVG y HTML nunca se sirven en línea; imágenes raster con `Content-Security-Policy: sandbox`.
- Rutas resueltas con `path.resolve` y comprobación de prefijo: ningún `storage_key` sale del directorio. La clave de almacenamiento es un UUID; el nombre original solo se guarda como dato.
- Cuota por workspace configurable (`ATTACHMENTS_QUOTA_MB`, ver README); `/api/health` informa el espacio libre del volumen.

## 13. Despliegue

- **Producción (Coolify):** aplicación Docker Compose apuntando a `compose.coolify.yml` del repositorio, rama `main`, despliegue automático en cada push. Servicios:
  - `migrate`: imagen del worker, ejecuta las migraciones de Drizzle y termina. `web` y `worker` dependen de que termine bien (a verificar en Coolify en F0: H10).
  - `web`: puerto 3000, `SERVICE_FQDN_WEB_3000=/`, volumen `attachments` en `/data/attachments`.
  - `worker`: puerto 3001, `SERVICE_FQDN_WORKER_3001=/ws`, mismo volumen.
  - Postgres 19 como recurso gestionado de Coolify en la misma red.
- **Enrutamiento:** el proxy de Coolify sirve `/` a la web y `/ws` al worker en el mismo dominio, con TLS automático. Plan B si el proxy recorta el prefijo: `WS_PATH=/` en el worker, o un subdominio `ws.` con cookies compartidas de Better Auth.
- **Salud:** Coolify vigila `GET /api/health?scope=self` en la web (web y base) y `GET /health` en el worker, y reinicia el que falle. `GET /api/health` agrega ambos (200 con todo arriba, 503 si falla la base o el worker; al worker lo llama en `WORKER_URL`) para el smoke y el README. `/health` del worker solo mira la base: la conexión `LISTEN` se recupera sola. Así una caída del worker no marca la web como enferma (D18). La sonda de la base es un `SELECT 1` con `query_timeout` igual a su plazo (2 s): si la conexión no responde, el pool la descarta en vez de dejarla ocupada, y las sondas que llegan dentro del plazo comparten la misma.
- **Imágenes:** procesos con un usuario del sistema sin privilegios, límites de memoria en el compose y tope de heap acorde. La web se construye con Bun y se ejecuta en Node con la salida standalone; su entrada (`start.mjs`, empaquetada con Bun) valida las variables antes de cargar el servidor de Next, que abriría el puerto antes de `instrumentation`. El worker y `migrate` comparten imagen de Bun con solo las dependencias de producción del worker y sin peers opcionales. El build de Next consume mucha memoria en el VPS; en un VPS de 2 GB o menos, swap o build fuera del servidor.
- **Copias:** en Coolify, copia diaria de Postgres con retención de 7 días y tarea programada diaria en el `worker` que empaqueta el volumen `attachments` en el volumen `attachment-backups` (retención de 7 días). `scripts/restore.sh` restaura ambas: la base en una transacción que solo se confirma si `pg_restore` leyó la copia entera, y los adjuntos extraídos aparte antes de sustituir los que hay. Procedimiento en el README.
- **Variables de entorno:** la lista completa y su descripción están en el [README](../README.md#variables-de-entorno). Se validan al arrancar con Zod; si falta una, el proceso no abre el puerto y nombra la variable.

## 14. Observabilidad

- Logs JSON con pino en web, worker y migraciones: `requestId`, `userId`, `via`, `actor_client`, duración. Nunca tokens, cookies ni la cabecera `Authorization`.
- `/api/health` informa: base, worker (listener, sockets, jobs pendientes, retraso del listener, schedules activos) y espacio libre del volumen.
- Sentry opcional en web y worker.

## 15. Decisiones

Cada decisión, en una línea de contexto y su porqué. Cambiar una decisión es editar su entrada con la fecha y el motivo, nunca borrarla.

| # | Decisión | Por qué | Salida si falla |
|---|---|---|---|
| D1 | Solo Postgres: datos, identidad, búsqueda, cola, cron y pub/sub. | Un servicio de datos y una copia de seguridad; el uso es de una persona más invitados. | Valkey para pub/sub y límite de tasa si algún día hay réplicas del worker o de la web. |
| D2 | Next estándar más un worker separado. | El servidor custom de Next no admite `standalone`; las conexiones largas y los jobs no son HTTP. | — |
| D3 | Bun en herramientas, worker y CLI; Node solo para ejecutar la web. | Velocidad e instalación única; binario AOT para el CLI; Next solo garantiza Node (S1–S3). | Worker en Node; CLI con `--compile` sin AOT o Node SEA. |
| D4 | Better Auth con el plugin `organization`. | Identidad en Postgres sin SaaS ni túneles; Auth.js v5 nunca salió de beta (S3). | — |
| D5 | Rutas HTTP de organización cerradas, todas (`set-active` también desde D38); toda mutación (aceptar invitaciones incluido) entra por `core`. | Esas rutas no pasan por `can()` ni emiten eventos (H3); aceptar por la ruta directa se saltaría el grant y el evento (auditoría 2026-12-20). | Filtrar en `hooks.before`. |
| D6 | Drizzle con driver `pg`. | Esquema en TypeScript, SQL de Postgres tipado, PGlite y Bun (S2, S5). | Kysely. |
| D7 | tRPC como única API. | Tipos compartidos por web, CLI, MCP y worker sin generar código. | oRPC. |
| D8 | Outbox en `events` + `event_outbox` + trigger + `LISTEN/NOTIFY` + pg-boss. | Un evento existe si y solo si el cambio se confirmó (S5); `event_outbox` garantiza la entrega aunque se pierda un `NOTIFY` (2026-12-21). | — |
| D9 | Membresía con un rol más grants solo para guests. | El rol cubre el caso común; el grant, el acceso puntual de H4. | — |
| D10 | Tokens personales de cuenta, con hash, scopes y workspace activo por petición. | Las estadísticas de foco cruzan workspaces; un token por workspace obligaba a trucos (decisión del autor). | — |
| D11 | UUID v7 interno y clave pública por workspace. | Orden temporal para eventos y cursores; claves dictables y estables al transferir. | — |
| D12 | Papelera con `deleted_at`; `events.task_id` sin FK; `events.workspace_id` con cascada. | La bitácora sobrevive a la purga; borrar un workspace borra sus datos personales. | — |
| D13 | `pragmatic-drag-and-drop` y menú "Mover a" para teclado. | Arrastre nativo en táctil; el teclado no arrastra, elige destino. | dnd-kit. |
| D14 | Español primero con `next-intl`. | Inglés en F5 sin tocar componentes. | — |
| D15 | `Temporal` nativo; polyfill solo en navegadores sin él. | Nativo en Node 26, Bun 1.5 y el binario (S6). | Polyfill también en servidor. |
| D16 | `bun lint` y `bun fmt`. | Cubren accesibilidad, hooks, Next, texto literal en JSX y formato (S4). | Biome. |
| D17 | `bun test` con PGlite (Postgres 19) y, para el worker, Postgres real con una base efímera por archivo (D29). | Misma versión de Postgres en tests y producción (S5). | Vitest. |
| D18 | Salud separada de web y worker. | Que la caída del worker no reinicie la web. | — |
| D19 | Límite de tasa en memoria por proceso: el de Better Auth por IP en autenticación y `rate-limiter-flexible` por email (inicio de sesión), sesión, token, IP y socket. | Un proceso por servicio. | Valkey (D1). |
| D20 | Exactamente un owner, con transferencia; índice único parcial. Quitar al owner, cambiar su rol o que abandone el workspace se rechaza: el único camino es la transferencia. | Decisión del autor; el índice impide dos owners y el trigger diferido `member_owner_required` impide cero (F0-T11); los casos de uso impiden cero (2026-12-21). | — |
| D21 | Las mutaciones de identidad del dominio (crear, borrar y transferir workspaces; invitar, aceptar, cancelar; quitar miembros y cambiar roles) son transacciones de `core` que escriben en las tablas de Better Auth y emiten su evento; no usan `auth.api`. | Con `auth.api` (H2) la escritura se confirmaba en otra conexión, sin su evento; el diseño anterior en dos pasos con reconciliación tampoco lo resolvía (2026-12-21). | Dos pasos con fallo seguro y reconciliación. |
| D22 | Producción en Postgres 19. | Igual que PGlite y el contenedor de desarrollo (S5). | — |
| D23 | Reconexión por `since` con ventana por `created_at` acotada por `transaction_timeout` y deduplicación en el cliente. | `seq` y UUID v7 se asignan antes del commit; transacciones concurrentes se confirman fuera de orden y un cursor estricto perdería eventos. Una ventana fija (1.000 `seq` o 60 s) también podía perder un commit tardío; acotar la duración de las transacciones la hace completa (2026-12-21). | Recarga completa del canal (`resync`). |
| D24 | Registro limitado a `FOCO_SIGNUP_EMAILS`; el resto solo por invitación y sin crear workspaces. | No es un SaaS (PRD §2.2); decisión del autor 2026-12-20. | — |
| D25 | Fechas sin zona (`date` + `time` opcional) y zona horaria por cuenta; "hoy" lo calcula el servidor. | Web, CLI y MCP deben coincidir; decisión del autor 2026-12-20. | — |
| D26 | Subtareas de un nivel, vistas dentro del padre. | Permisos sin recursión y tablero simple; decisión del autor 2026-12-20. | — |
| D27 | Owner, admin y member crean estructura; columnas, archivar y borrar son de owner y admin; los proyectos no se borran. | Decisión del autor 2026-12-20; los tokens pueden crear estructura con `write` pero nunca archivar ni borrar. | — |
| D28 | Nombres de tools MCP sin prefijo. | El cliente MCP ya las agrupa por servidor (`foco`); un prefijo duplicaría el nombre. | — |
| D29 | Tests de integración contra el Postgres de compose, creando y borrando una base por archivo de test (`foco_test_<aleatorio>`); sin Testcontainers. | Testcontainers exige el socket de Docker dentro de `dev`, lo que da root en el equipo del autor (2026-12-21). | Testcontainers con un daemon de Docker sin root. |
| D30 | `FOCO_ENV` (`development`, `test`, `production`) separa el entorno de Foco de `NODE_ENV`. Si falta, vale `production` cuando `NODE_ENV=production` y `development` en otro caso; `test` se fija a propósito. | Los E2E corren con `next start` (que fija `NODE_ENV=production`) y necesitan el buzón local; un despliegue sin la variable debe quedar en el modo seguro (2026-12-21). | Ejecutar los E2E contra `next dev`. |
| D31 | La verificación del email se ata al navegador del alta: el alta que crea la cuenta guarda en su credencial el hash de una prueba aleatoria (`account.signup_proof_hash`, sin caducidad) y la deja en una cookie; las altas simuladas reciben un valor que no corresponde a nada. Si el enlace se abre sin esa prueba, la contraseña del alta se anula antes de marcar el email como verificado; la cuenta entra y se fija otra con "Recuperar contraseña". Fijar una contraseña nueva borra la prueba en la misma escritura. | La contraseña la elige quien pide el alta, no necesariamente quien tiene el buzón: sin esto, cualquiera podría preparar una cuenta con un email ajeno de la lista o invitado y entrar cuando su dueño la verificase (revisión de F0-T09, 2026-12-21). | Pedir la contraseña después de verificar, no en el alta. |
| D32 | El buzón local de desarrollo es una tabla de Postgres (`dev_mail`, los últimos 500 emails por orden de llegada) que escribe el transporte de `@foco/email` y lee `/dev/buzon`. Con `FOCO_ENV=test` el transporte es siempre el buzón, aunque haya clave (los E2E montan el clon con su `.env`); en `development`, el buzón sin `RESEND_API_KEY` y Resend con ella; en producción, Resend, y sin clave el proceso no arranca. La elección se hace al arrancar con el `FOCO_ENV` efectivo (D30) y `createDevMailbox` se niega con `production`. El transporte de Resend no arranca con `RESEND_DEBUG=true`, porque el SDK escribiría en la consola errores crudos con direcciones. La tabla existe también en producción (mismas migraciones), vacía. | La web y el worker son procesos distintos y los E2E usan su propia base efímera: una tabla la ven todos sin otro servicio, y los tests la leen igual que la página (F0-T10, 2026-12-21). | Memoria del proceso (la web no vería los del worker); carpeta en disco (no compartida entre contenedores); Mailpit (otro servicio). |
| D33 | Invitaciones en `core` (F0-T12): vigencia de 7 días, que reenviar renueva; volver a invitar al mismo email cancela su pendiente (por rol, todas; de guest, la del mismo recurso). Invitar y reenviar devuelven los datos del email leídos de la base en ese momento y la API lo envía tras confirmar; el email nunca va en un evento. Aceptar dos veces responde `Conflict`; una invitación cancelada, caducada, usada o con el grant manipulado responde 404, y la de otro email, `Forbidden`. A quien ya es guest, invitarle a un recurso le suma el grant sin invitación y cancela las pendientes a ese recurso. Quitar a alguien cancela sus invitaciones pendientes a ese workspace. Orden de bloqueo común en personas e invitaciones: el workspace, un candado por workspace y email del invitado, la membresía y la invitación. Aceptar bloquea el workspace `FOR KEY SHARE` (borrarlo espera); invitar, cancelar, reenviar, quitar y cambiar roles, `FOR NO KEY UPDATE` antes de autorizar, así que van de una en una por workspace y dos admins no se degradan a la vez. La caducidad se compara con `clock_timestamp()` tras los candados. | La vigencia no la fija el PRD; 7 días cubre una semana laboral. Leer de la base al enviar resuelve H5 sin depender de Better Auth. | Vigencia configurable por instancia si hace falta. |
| D34 | Web base (F0-T14). `tokens.css` copia los colores de DESIGN-SYSTEM en el `@theme` de Tailwind tras borrar su paleta (`--color-*: initial`): no hay más colores que los tokens. `bun run check-contrast` lee del documento los colores y los pares, y falla si `tokens.css` no coincide, si un par no llega a su umbral o si una razón escrita no es la calculada. `proxy.ts` solo comprueba que hay cookie de sesión; cada página y cada procedimiento validan la sesión. Los servicios del proceso web se crean al arrancar el servidor (`instrumentation.ts`), no al compilar: con variables que no valen, el proceso sale con 1 antes de aceptar peticiones. Solo con `next dev`, `next.config.ts` lee el `.env` de la raíz sin pisar el entorno; `next build` y `next start` no lo leen. Next corre sin telemetría ni archivos para agentes (`agentRules: false`). | El documento es la fuente única de los colores y el script impide que el código se aparte de él. `next build` importa las rutas sin variables de entorno. Next solo lee el `.env` de su carpeta, y con `--env-file` de Node sus procesos hijos no arrancan (2026-12-21). | Generar `tokens.css` desde el documento en cada build. |
| D35 | E2E (F0-T14b): `bun run test:e2e` crea la base `foco_e2e_<aleatorio>`, la migra, construye la web y corre Playwright contra dos `next start` del mismo build sobre esa base: uno con `FOCO_ENV=test` y una `RESEND_API_KEY` definida (los emails van igualmente al buzón) y otro con `FOCO_ENV=production`. Los procesos hijos reciben un entorno mínimo, sin el `.env` del clon. Cada test llega con su propia `x-forwarded-for`, para que los límites por IP de Better Auth no se crucen entre tests. Los tests leen los emails en `/dev/buzon`, que muestra su HTML en un `iframe` sin scripts ni mismo origen. | Probar el build que se despliega y lo que en producción no existe, sin que la configuración local de quien los lanza cambie el resultado (2026-12-21). | Leer el buzón con consultas a la base desde los tests. |
| D36 | Disponibilidad del handle mientras se escribe (F0-T15): `GET /api/auth/handle-available?handle=` en un plugin propio de Better Auth dentro de `core`, que responde `{ available }` y usa el limitador por IP de Better Auth (30 consultas por minuto). Los formularios de cuenta validan con los esquemas de `@foco/core/account-forms`, que solo dependen de Zod y de la política de contraseñas. | La consulta no revela más que el alta (un handle ocupado ya responde 400 exista o no el email) y queda bajo el mismo límite por IP que las demás rutas sin sesión; los esquemas compartidos evitan que web y servidor discrepen (2026-12-21). | Procedimiento tRPC sin sesión con un limitador propio; validar el handle solo al enviar. |
| D37 | Páginas del servidor (F0-T16): llaman al router con `createApiCaller` de `@foco/api` (`appRouter.createCaller` con la sesión de las cabeceras), no a `core` ni a la base; sin sesión llevan a `/entrar?volver=`, y un `NOT_FOUND` o `FORBIDDEN`, a la 404 (el error se reconoce con `isPublicError`, que no depende de `instanceof`: Next carga `@foco/api` en más de un bundle). Una página no puede escribir cookies, así que esa lectura no renueva la sesión (`disableRefresh`): la renueva la siguiente respuesta de la API, que sí entrega la cookie. En el navegador, `@trpc/tanstack-react-query` sobre un `QueryClient` por pestaña, sin reintentos. El inicio tras entrar lo decide `core` (`workspaces.home`) y la página fija el activo si hace falta (D38). | Mantiene D7 también en el servidor: los mismos permisos, validación y errores públicos que por HTTP, sin un segundo camino a `core`. | Leer `core` directamente desde las páginas. |
| D38 | Workspace activo (F0-T16d, 2026-12-21): lo cambia `core` en una sola sentencia condicionada a la membresía (con `FOR SHARE`) y, si se pide, al activo visto (`expected`); la API lo lee siempre de la base, no de la cookie cacheada. La ruta `organization/set-active` del plugin se cierra. | Con la ruta del plugin, la comprobación de Foco y la del plugin iban separadas: dos cambios solapados con una membresía que desaparecía podían dejar el activo equivocado (fila 41 del plan de F0), una respuesta antigua devolvía la cookie cacheada con el activo anterior (fila 50) y otra pestaña podía quedar pisada (fila 67). | Condicionar el hook del plugin al valor exacto que vació y reescribir la cookie cacheada en cada cambio. |
| D39 | Aviso de revocación (F0-T17, 2026-12-21): `pg_notify('foco_credentials', <id>)` lo hace un trigger `AFTER DELETE` sobre `session` (migración 0008), no el caso de uso que revoca. El handshake del socket lee la sesión de la base (`disableCookieCache`) y el worker no tiene SQL propio: consumidor del outbox, LISTEN, sesiones y reparto viven en `core`. | Las revocaciones de sesión son rutas de Better Auth (cerrar sesión, revocar, cambio de contraseña), no casos de uso de Foco: solo un trigger las ve todas, y como todo NOTIFY sale tras el commit. | Hooks `after` de Better Auth en cada ruta que borra sesiones; se escaparían las que borra la base (cambio de contraseña) o la cascada de una cuenta. |
| D40 | La semilla de desarrollo (F0-T21, 2026-12-22) se niega antes de conectar si el `FOCO_ENV` efectivo es `production` (D30) o si `DATABASE_URL` o `APP_URL` apuntan a un host que no es local (`localhost`, `127.0.0.1`, `[::1]`, el servicio `postgres` de compose o un socket Unix). De la base cuenta el host que usaría node-postgres (`?host=` y `PGHOST` mandan sobre el de la URL). Además, ya conectada y antes de escribir, exige que el servidor lleve `cluster_name=foco-dev`, que solo fija el Postgres de `compose.dev.yml` al arrancar (ni una conexión ni `ALTER DATABASE` pueden ponerlo): un túnel local a producción no lo tiene. Todo va en una transacción. La cuenta demo tiene una contraseña pública (README); si ya existe con otra contraseña, sin verificar, o `FOC` es de otra cuenta, la semilla falla sin tocar nada. | "Contra la URL de producción" se entiende como cualquier destino no local: una base remota con variables de desarrollo no es de desarrollo. | Una lista de URLs de producción, que habría que mantener y se puede olvidar; solo el host, que no distingue un túnel. |
| D41 | Copias de base y adjuntos (F0-T22, 2026-12-22): la de adjuntos va después de la de la base, en la hora siguiente. Para que la pareja restaure sin referencias rotas, el almacenamiento de adjuntos (F3-T05) escribe el archivo antes de confirmar su fila y borra el archivo como pronto 24 h después de borrar la fila (purga y limpieza). Al restaurar, un archivo sin fila es un huérfano que la limpieza retira. | Las dos copias no pueden ser del mismo instante sin parar la aplicación; así toda fila de la copia de base tiene su archivo en la de adjuntos. | Parar web y worker durante las copias, o volcar base y adjuntos desde un único job del worker. |
| D42 | Esquema de trabajo (F1-T01, 2026-12-22): la jerarquía se comprueba en la base con claves foráneas compuestas (por eso `boards` y `task_tags` llevan `workspace_id`) y una clave diferida del padre en el mismo tablero; el nivel único de subtareas lo hace un trigger que escribe (sin cambiarla) la fila del padre, para que un cambio concurrente de ese padre choque con él también en `REPEATABLE READ`, y rechaza un padre que la transacción no ve. Las posiciones de `fractional-indexing` se guardan con collation `C`. | Un caso de uso con un id mal resuelto no puede dejar datos de dos sitios mezclados; dos transacciones que por separado son válidas no encadenan dos niveles (la escritura en la fila del padre serializa los dos cambios); con la collation del idioma, Postgres ordenaría las claves de otra forma que la librería. | Solo comprobaciones en los casos de uso (un fallo ahí cruzaría workspaces); `CHECK` sin bloqueo o solo `FOR SHARE` (dos niveles con transacciones concurrentes, en `REPEATABLE READ` también con `FOR SHARE`); posiciones enteras reindexadas (D13 ya eligió fractional-indexing). |
| D43 | Estructura (F1-T02, 2026-12-22): los casos de uso de proyectos, carpetas, tableros y tags bloquean en el orden workspace → proyecto → carpeta → tablero (el workspace con `FOR KEY SHARE`, para no cruzarse con su borrado; `FOR SHARE` quien crea dentro; `FOR NO KEY UPDATE` archivar, desarchivar y renombrar el proyecto; `FOR UPDATE` borrar una carpeta o un tablero, que después comprueba que siga vacío). Las altas de carpetas y tableros de un proyecto toman su turno (`pg_advisory_xact_lock`) antes de leer la última posición, para no repetir clave; como todo caso de uso de escritura, corren en READ COMMITTED fijado por `writeUseCase`, no por el servidor, y rechazan una transacción exterior con otro nivel. Las escrituras de tags de un workspace también hacen turno, para que dos renombrados cruzados den `tag_exists` y no un interbloqueo. Un guest no ve los tags del workspace: renombrar uno le da 404. Un proyecto archivado rechaza cualquier cambio de estructura con `Conflict('project_archived')` hasta desarchivarlo. El slug de proyectos y tableros sale del nombre, es único en su workspace o proyecto y no cambia al renombrar. Un tablero nace con las columnas «Por hacer», «En progreso», «Hecho» y «Cerrada», una por categoría: son datos del tablero, no textos de la interfaz. | Un alta y un borrado a la vez terminan con un resultado coherente («no está vacía» o «no existe»), nunca con un error interno de clave foránea; los enlaces no se rompen al renombrar. | Comprobar el vacío sin bloquear (el alta concurrente fallaría con un 500); slug regenerado al renombrar (rompería enlaces compartidos). |
| D44 | Columnas (F1-T03, 2026-12-22): crearlas, renombrarlas, reordenarlas, cambiar su categoría y borrarlas es `structure.manage`, con el tablero en `FOR NO KEY UPDATE` (un cambio de columnas a la vez por tablero, y espera a quien crea o mueve tareas en él con `FOR SHARE`). Borrar una columna con tareas fuera de la papelera exige un destino del mismo tablero (`Conflict('column_not_empty')` sin él); las tarjetas pasan al final del destino en su orden (las subtareas conservan su posición entre hermanas) y cada traslado lo emite el actor `system` (`task.moved`), mientras `column.deleted` lleva a quien borró. Las de la papelera se quedan sin columna. La última columna no se borra (`Conflict('last_column')`). Antes de mirar sus tareas, el borrado bloquea la columna `FOR UPDATE`. | Las tareas nunca quedan sin columna fuera de la papelera, ni siquiera con un escritor que no bloquee el tablero; la bitácora distingue la decisión de una persona de sus consecuencias automáticas. | Borrar las tareas con la columna (pierde trabajo); traslados a nombre de quien borra (la tarea parecería movida a mano). |
| D45 | Tareas (F1-T04, 2026-12-22): crearlas exige `project.write` (también para subtareas, así que un grant de tarea no crea) y editarlas `task.write`, nunca en la papelera ni en un proyecto archivado. El número sale de `next_task_number` con la fila del workspace bloqueada por el propio `UPDATE`, antes de leer la última posición: las altas de un workspace van de una en una desde ahí. Una subtarea va al tablero de su padre (un padre de otro tablero es `NotFound`) y se ordena entre sus hermanas. Título de 1 a 200 grafemas y descripción de hasta 20 000 (`Intl.Segmenter`), ningún grafema de más de 32 unidades UTF-16; el título necesita algo visible, convierte saltos de línea y tabuladores en espacios y rechaza el resto de controles y las marcas de dirección; antes de normalizar, un tope en unidades corta las entradas desmesuradas, y todo se valida antes de tomar bloqueos. Fechas con `Temporal.PlainDate` (sin `Date`), hora `HH:MM`, y el inicio no puede ir después del vencimiento (sin hora, el inicio cuenta como 00:00 y el vencimiento como 23:59). Estimación de 0 a 60 000 minutos. Editar con los mismos valores no escribe ni emite (`NothingChanged` deshace la transacción y devuelve el resultado); `task.updated` lleva solo lo que cambió y, de la descripción, solo `descriptionChanged`, para no pasar de los 64 KB del socket. | Claves sin huecos ni repetidas con altas concurrentes; longitudes que coinciden con lo que ve la persona, sin que un emoji compuesto cuente por once ni un «zalgo» por uno. | Secuencia de Postgres por workspace (deja huecos al deshacer); límites en unidades UTF-16 (castiga emoji y escrituras no latinas). |
| D46 | Asignados, tags y checklists (F1-T05, 2026-12-22): todos exigen `task.write` sobre la tarea, fuera de la papelera y de un proyecto archivado, con la tarea bloqueada `FOR NO KEY UPDATE` tras su workspace y proyecto (`writableTask`). Se asigna con la lista completa, y solo a quien `can()` deja leer la tarea; cualquier otro id responde `NotFound`, igual que uno inventado. Los tags son del workspace de la tarea, y un guest solo usa los que ve (los que lleva alguna tarea que puede leer); el resto responde `NotFound`. La lista de asignados pedida se comprueba entera, así que quien perdió el acceso no se queda por seguir en ella. Los eventos de ítems no llevan su texto (64 KB del socket). Checklists e ítems se buscan siempre desde la tarea indicada. Topes: 20 asignados, 20 checklists por tarea y 200 ítems por checklist; el ítem es una línea de hasta 500 grafemas y el nombre de checklist, de hasta 200. Repetir el estado actual (mismo tag, misma lista, mismo ítem) no escribe ni emite. | Un id adivinado o de otra tarea no revela ni toca nada; los topes acotan lo que una petición puede inflar una tarea. | Asignar a cualquier miembro del workspace (un guest vería tareas que no le corresponden); resolver ítems por su id sin la tarea (IDOR). |
| D47 | Mover y transferir (F1-T06, 2026-12-22): una tarea se nombra por UUID o por clave (`FOC-42`, sin distinguir mayúsculas). Todo cambio de una tarea bloquea workspace → proyecto → tablero (`FOR SHARE`) → tarea (`FOR NO KEY UPDATE`, la fila sola: con un join, Postgres la revisaría tras la espera contra el tablero viejo) → columna destino (`FOR NO KEY UPDATE`, turno para repartir posiciones de tarjetas; también al crear). Mover escribe solo su fila, entre sus dos vecinas (se leen solo esas, con el índice parcial `tasks_column_position_idx`; las de la papelera cuentan, para no repetir su posición al restaurarlas), y una tarjeta de referencia que el actor no puede leer no existe; una subtarea solo cambia de columna y no toma el turno. Transferir exige `task.write` en origen y `project.write` en el destino, y un guest (por su rol, no por los scopes del token) solo transfiere dentro del mismo proyecto (403, porque ve el destino); el mismo tablero como destino es `Invalid` solo tras comprobar que el destino es visible; toma la tarea en `FOR UPDATE` y sus subtareas antes que nada del destino, lleva las subtareas (también las de la papelera) a la primera columna de su categoría o a la del padre, y pide columna (`Conflict('column_required')`) si no hay una equivalente para la tarea. El alta de una subtarea bloquea al padre en `FOR NO KEY UPDATE` (no `KEY SHARE`): con los dos bloqueos débiles, alta y transferencia se interbloquean (race.create-subtask-while-transferring-parent); cualquiera de los dos fuertes basta, y se dejan ambos. El evento `task.transferred` lleva cuántas subtareas, no sus ids, por el límite del socket (§8). Si la tarea cambió de tablero mientras se esperaba, `Conflict('task_changed')`. | Dos que sueltan en el mismo hueco no repiten clave; mover, transferir, crear subtareas y gestionar columnas a la vez terminan sin interbloqueos y con eventos que describen el estado final. | Posiciones sin turno (claves repetidas); bloquear la tarea antes que el tablero (ciclo con el borrado de columnas); leer la columna entera en cada movimiento. |
| D48 | Papelera (F1-T07, 2026-12-22): enviar pone en `deleted_at` un `clock_timestamp()` leído una vez (no `now()`, que repetiría el instante de dos envíos dentro de una misma transacción) en la tarea y en sus subtareas que no estaban ya en la papelera; todas comparten ese instante, que es lo que las une: restaurar devuelve la tarea y las subtareas con su mismo `deleted_at`, y las enviadas antes por separado siguen allí. Una subtarea no vuelve sola con su padre en la papelera (`Conflict('parent_trashed')`). Conservan columna y posición, que nadie reutiliza porque las vecinas de un hueco cuentan las de la papelera (D47); si la columna se borró, la tarea vuelve a la primera columna del tablero (al final, si es una tarjeta; también una subtarea restaurada sola) y las subtareas que vuelven con ella sin columna, a la suya. Enviar o restaurar lo que ya lo está no cambia nada (sin evento). Bloqueo: tarea y luego subtareas, como al transferir (al restaurar, el UPDATE ya las bloquea; se toman antes para fijar el orden). Una tarea en la papelera no admite otra escritura (`Conflict('task_trashed')`), no ancla un movimiento, no cuenta para vaciar una columna ni hace visible un tag a un guest; solo la alcanzan su resolución por clave y restaurar. Los eventos `task.trashed` y `task.restored` llevan cuántas subtareas, no sus ids (§8). | Restaurar devuelve lo que se fue junto, y una tarea en la papelera no aparece ni se usa en ningún sitio. | Una marca de lote aparte (una columna más para lo que ya da el instante de la transacción); restaurar todas las subtareas (devolvería las que se enviaron solas). |
| D49 | Grants sobre tareas reales (F1-T08, 2026-12-22): `can()` no cambia; todos los casos de uso de tareas pasan por `writableTask` o `authorize`, y un test por regla de PRD §5.3 los recorre con grants de proyecto y de tarea. Para escribir, la tarea se resuelve (por UUID o por clave) en una sola consulta que exige ser miembro de su workspace y, a un guest, algún grant sobre su proyecto, ella o su padre (la regla de lectura de `can()`, repetida como filtro: `can()` sigue decidiendo): una tarea que el actor no puede ver y una que no existe cuestan lo mismo y dan el mismo `NotFound`, para quien no es miembro y para un guest sin grant (escalation.key-enumeration-no-leak, medianas a menos de ×1,4 con muestras alternas, en PGlite y en Postgres real; sin el filtro, ×3–×4). El padre de una subtarea nueva se busca igual y sin bloqueo antes de bloquearlo: uno de otro tablero o workspace no hace esperar a nadie. | Ninguna respuesta ni tiempo distingue una tarea ajena de una inexistente. | Igualar el trabajo de ambos caminos con consultas de relleno (frágil y caro). |
| D50 | Listados (F1-T09, 2026-12-22): `tasks.list` (tablero y lista) exige `project.read`, así que un guest con grant de tarea no ve el tablero; filtra por asignados, tags, prioridad, categoría y grupo de fecha (varios valores de un filtro se suman; filtros distintos se exigen todos), ordena por posición (cada subtarea tras su padre), fecha, prioridad, creación o título, y corta en 1000 con `truncated`. `tasks.mine` agrupa por día de vencimiento (la hora no cuenta) en Vencidas, Hoy, Esta semana, Más adelante y Sin fecha (DP-19). "Hoy" sale de `Temporal.Now` en la zona de la cuenta (una zona inválida cuenta como UTC) y la semana va de lunes a domingo; los casos de uso aceptan un `now` que solo pasan los tests. Ninguno devuelve tareas en la papelera; Mis tareas tampoco las de proyectos archivados ni lo terminado, y a un guest solo le muestra lo que hoy puede leer: el filtro de grants de D49 va en la consulta, antes del límite (sin comprobaciones fila a fila); del padre de una subtarea solo da id y título si un grant suyo alcanza al padre. Cada grupo trae hasta 200 tareas y dice si hay más; el resto se pide por grupo con `offset`, así ningún grupo tapa a otro. Una membresía que ya no existe al leerla es `NotFound`, y un workspace mal formado también; a un guest sin lectura del proyecto no se le dan los ids de tablero y proyecto. Todo caso de uso de lectura corre en `READ ONLY` y `REPEATABLE READ`: sus consultas ven una sola instantánea (columnas y tarjetas, los grupos de Mis tareas). Los filtros se validan con Zod en `schemas/task-list.ts`, sin dependencias de la base, la misma fuente que usará la URL de la web. | Web, CLI y MCP muestran los mismos grupos y el mismo orden porque los calcula el servidor. | Calcular "hoy" en el cliente (cada uno con su reloj y su zona); una paginación por cursor, aplazada hasta que un tablero pase de 1000 tareas. |
| D51 | Router de trabajo (F1-T10, 2026-12-22): `projects`, `folders`, `boards`, `columns`, `tags`, `tasks` y `checklists` son procedimientos delgados con la sesión de la cookie cacheada (la de la base queda para gestión de cuenta, workspace y personas). Su entrada es estricta y solo da la forma y un tope de tamaño; `core` valida el contenido y resuelve y autoriza cada id, también los de un arrastre (dnd.drag-data-not-trusted): la posición nunca llega del cliente. Cada procedimiento con sesión gasta un punto de un cupo de 600 por minuto y sesión, en memoria (`SESSION_RATE_LIMIT` en `core/src/limits/session.ts`); los de un lote cuentan uno a uno, el manejador HTTP y el llamador de las páginas comparten el cupo, y una sesión que ya lo agotó se rechaza antes de leer de la base su workspace activo. | Un arrastre falsificado no puede situar nada donde quien llama no puede escribir; un cliente desbocado no tumba la base. | Validar el contenido también en la API (dos fuentes de verdad); limitar por petición HTTP (un lote lo esquivaría). |
| D52 | Barra lateral (F1-T11, 2026-12-22): `workspaces.structure` da por dirección los proyectos (por nombre), carpetas y tableros (por posición) que quien mira puede leer, con `allowed.create` (`structure.create`) y `allowed.manage` (`structure.manage`); un guest solo ve los proyectos con grant de proyecto (`can()` confirma cada uno); para el equipo decide una sola llamada a `can()`, porque leer un proyecto depende del rol y no del proyecto. Elegir otro workspace en el selector espera a la activación en curso, y «Mis tareas» también (D38). El árbol es navegación con desplegables (botones con `aria-expanded` y enlaces), no `role="tree"`: se recorre con Tab y Escape cierra, sin el modelo de flechas de un árbol ARIA. De 768 a 1023 px la barra es de iconos y el árbol se abre en un panel; por debajo, en la barra superior, hasta que llegue la navegación inferior con sus vistas. | Los controles visibles siguen a `can()` y cada acción se vuelve a comprobar; la navegación con desplegables es el patrón recomendado para menús de sitio. | Un `role="tree"` con flechas (más estado y más fácil de romper); pedir la estructura por proyecto (una consulta por nodo). |
| D53 | Vista de tablero (F1-T12, 2026-12-22): `tasks.list` añade `allowed` (`write` con `project.write`, `manageColumns` con `structure.manage`, ambos falsos en un proyecto archivado) y `people`, lo público (nombre, handle, avatar) de los asignados de las tarjetas devueltas: quien puede leer la tarea puede ver a quién está asignada (`resource.people`). La web pinta el tablero con TanStack Query sobre la carga del servidor y lo invalida tras cada mutación; el alta rápida y la gestión de columnas son formularios en la propia columna. Los títulos llevan `dir="auto"` y `unicode-bidi: isolate`; fechas y contadores se marcan como datos. El botón `⋯` de la tarjeta y su enlace a `/t/<clave>` llegan con «Mover a» (F1-T14) y el panel de tarea (F1-T15). | La tarjeta pinta asignados sin una lista de personas que un guest no puede pedir; nada se ofrece que `core` vaya a rechazar. | Pedir las personas aparte con `members.list` (un guest no la tiene); hojas o diálogos para el alta (más pasos en escritorio). |
| D54 | Arrastre (F1-T13, 2026-12-22): cada tablero montado tiene una identidad propia (`Symbol`) que viaja en los datos del arrastre; columnas y tarjetas solo aceptan tarjetas de esa identidad y solo se registran si `allowed.write`. Lo externo (texto, archivos) no tiene destino. Soltar sobre la mitad superior o inferior de una tarjeta da su vecina (`afterTaskId`); sobre la columna, al final. El movimiento se pinta en la caché de TanStack Query, se anuncia en la región de estado y, si el servidor falla, se restaura la copia anterior y un toast ofrece «Reintentar»; tras cada intento se vuelve a pedir el tablero. Los toasts viven en el marco de la app (`ToastProvider`), con una sola región `output` para toasts y anuncios. | Un arrastre de otra pestaña o de otro tablero montado no puede mover nada aquí; el servidor sigue siendo quien decide (D51). | Estado local del tablero en vez de la caché (dos fuentes de verdad); una librería de toasts (sin fila en §4 y más de lo que hace falta). |

## 16. Hipótesis por verificar

Vienen de la documentación anterior, que describía una implementación que **nunca existió**. Cada una se convierte en un test en la fase indicada; hasta entonces no son hechos.

| # | Hipótesis | Se verifica en |
|---|---|---|
| H1 | La clave del workspace debe asignarse en `beforeCreateOrganization` porque la columna es `NOT NULL`. | **Refutada** (F0-T09, `hypotheses.test.ts`): `key` es un campo adicional requerido y el plugin rechaza el alta sin él con 400 antes de escribir. No aplica a Foco: los workspaces los crea `core` (D5). |
| H2 | Better Auth escribe con su propia conexión y sus hooks no comparten su transacción. | **Confirmada** (F0-T09) contra Postgres 19 real (`hypotheses-pg.test.ts`, base efímera de D29): desde un hook dentro del alta, la conexión de Foco no ve la cuenta sin confirmar; si el alta falla, Better Auth revierte la suya y lo escrito por Foco se queda (un evento huérfano). Los hooks `after` llegan ya confirmados (`hypotheses.test.ts`). Un hook que necesite consultar dentro del alta usa `getCurrentAdapter` (registro limitado). |
| H3 | Las rutas HTTP del plugin `organization` (`list-members`, `get-full-organization`, `update`, `leave`…) no miran el rol y dejan a un guest leer emails. | **Confirmada** (F0-T09): de serie, un guest lee por HTTP los miembros con sus emails. Foco las cierra (`auth.organization-http-routes-closed`). |
| H4 | `createOrganization` no reescribe la cookie cacheada: hay que llamar a `setActive` o el workspace activo tarda minutos en cambiar. | **Confirmada** (F0-T09): crear cambia el activo en la base, pero `get-session` con la cookie cacheada sigue devolviendo el anterior hasta que caduca (60 s). Lo mismo pasa si `core` escribe el activo. Desde D38 no importa: Foco no lee el activo de la cookie, sino de la base. |
| H5 | `resend` en invitaciones reenvía la pendiente con su rol y grant antiguos sin pasar por los hooks. | **Confirmada** (F0-T09): reenviar con otro rol manda el email con el rol antiguo, no cambia la fila y no llama a `beforeCreateInvitation`. La ruta está cerrada; el reenvío es un caso de uso de `core` que lee los datos vigentes (F0-T12, `auth.invite-resend-uses-current-data`, D33). |
| H6 | `next dev` recompila al detectar escrituras en `apps/web` durante los E2E: los E2E corren contra `next build` y `next start`, con artefactos fuera de `apps/web`. | **Evitada** (F0-T14b): los E2E corren con `next start` sobre el build, y los resultados de Playwright van a `test-results/` y `playwright-report/` de la raíz. |
| H7 | El hook `afterAddMember` no sabe quién actúa; los eventos de membresía los emite el caso de uso de `core`. | **Confirmada** (F0-T09): recibe `member`, `user` y `organization`, sin la cuenta que actúa; además salta también para el creador de un workspace. |
| H8 | `bun lint` incluye la regla `react/jsx-no-literals` suficiente para la regla de textos de ESTANDARES en todo `apps/web`. | **En parte** (F0-T02): con el override de `apps/web/**/*.tsx`, `bun lint` sale con 1 ante texto escrito en JSX (`scripts/lint-rules.test.ts`), pero no ve cadenas guardadas en variables (`const label = "Guardar"`). No basta: desde F0-T14b lo completa el comprobador de texto visible de los E2E (`apps/web/e2e/support/visible-text.ts`), que compara con `es.json` el texto renderizado de cada página, incluidas las etiquetas accesibles ([ESTANDARES §1](./ESTANDARES.md#1-reglas-no-negociables), regla 5). |
| H9 | pg-boss descarta (no reemplaza) jobs con el mismo `singletonKey`. | F2 |
| H10 | Coolify respeta `depends_on` con `condition: service_completed_successfully` para el servicio `migrate`. | F0. Docker Compose lo respeta (`scripts/check-images.sh`, F0-T19); falta verlo en Coolify en el primer despliegue (F0-T22). |

## 17. Validación del stack (2026-12-20)

Spikes desechables ejecutados en el contenedor de desarrollo (Bun 1.5.0, Node 26.15.1, Postgres 19.0).

| Spike | Resultado |
|---|---|
| S1 CLI AOT | **Pasa con condiciones.** commander + Ink + cliente tRPC + MCP stdio + env-paths en `--compile --aot`: 89 MB, arranque medio de 35 ms (163 MB y 51 ms sin AOT). `Temporal` disponible dentro. Condiciones: un build por sistema operativo; `--external react-devtools-core`; notificación del sistema propia. |
| S2 Worker en Bun | **Pasa.** `Bun.serve` + `LISTEN/NOTIFY` + trigger + pg-boss + Drizzle contra Postgres 19. Del insert al socket: p50 3,3 ms, p95 5,2 ms (100 operaciones). Con AOT, p95 13,9 ms: el worker corre en JIT. `bun build --compile --aot` hace typecheck y falla con errores de TypeScript. |
| S3 Web | **Pasa.** Next 16.5.3 construido con Bun en ~10 s con typecheck de TypeScript 7.1.2; `standalone` de 37 MB en Node 26. Registro con Better Auth 1.7.31 por HTTP; el worker en Bun valida la cookie con `auth.api.getSession` y rechaza una falsa. TS 7 exige `compilerOptions.types` explícito. |
| S4 Lint y formato | **Pasa.** `bun lint` detecta jsx-a11y, `rules-of-hooks`, `exhaustive-deps`, reglas de Next y `react/jsx-no-literals`, con salida 1. `bun fmt --check` falla con archivos sin formato. `bun fmt` ignora las rutas de `.gitignore`. |
| S5 Tests | **Pasa.** Outbox con PGlite (`NOTIFY` solo tras commit, nada tras rollback) en `bun test`, Vitest sobre Bun y Vitest sobre Node. PGlite 0.6.3 es PostgreSQL 19.0. Arranque de PGlite ~3 s por base. |
| S6 Temporal | **Pasa.** Global en Bun 1.5, Node 26 y el binario AOT. |
