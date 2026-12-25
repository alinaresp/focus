---
scope: fase-1
tipo: plan-de-implementacion
prd: docs/PRD.md
---

# Plan F1 — Tareas y Kanban en tiempo real

**Fase:** F1 · **Hitos:** 4 · **Estado:** código hecho; faltan las pruebas del autor (teléfono real y persona externa, §9) · **Última actualización:** 2026-12-24

**Fuente normativa:** [PRD](../PRD.md) [§4 Fases de entrega](../PRD.md#4-fases-de-entrega) (fila F1), [§5 Modelo de acceso](../PRD.md#5-modelo-de-acceso), [§7 Proyectos, carpetas y tableros](../PRD.md#7-proyectos-carpetas-y-tableros), [§8 Tareas](../PRD.md#8-tareas) ([§8.1](../PRD.md#81-contenido), [§8.2](../PRD.md#82-mover-y-transferir), [§8.3](../PRD.md#83-papelera)), [§9 Tiempo real](../PRD.md#9-tiempo-real), [§16 Clientes y paridad](../PRD.md#16-clientes-y-paridad) (columna web), [§19.1 Criterios de éxito](../PRD.md#191-criterios-de-éxito) (C1, C4 y C5), [§22 Checklist de salida](../PRD.md#22-checklist-de-salida) y [§23 Decisiones de producto](../PRD.md#23-decisiones-de-producto).

**Documentos vinculantes:** [AGENTS](../../AGENTS.md) · [TRD](../TRD.md) [§5](../TRD.md#5-modelo-de-datos), [§6](../TRD.md#6-permisos), [§7](../TRD.md#7-eventos-de-dominio), [§8](../TRD.md#8-tiempo-real), [§15](../TRD.md#15-decisiones) y [§16](../TRD.md#16-hipótesis-por-verificar) · [ESTANDARES](../ESTANDARES.md) · [FLUJO](../FLUJO.md) [§6 a §11](../FLUJO.md#f1--tareas-y-kanban-historia-h1) · [DESIGN-SYSTEM](../DESIGN-SYSTEM.md) · [TESTING-ADVERSARIAL](../TESTING-ADVERSARIAL.md) [§4.2](../TESTING-ADVERSARIAL.md#42-permisos-can-y-escalada), [§4.3](../TESTING-ADVERSARIAL.md#43-idor), [§4.4](../TESTING-ADVERSARIAL.md#44-carreras-y-orden), [§4.5](../TESTING-ADVERSARIAL.md#45-contenido-hostil), [§4.7](../TESTING-ADVERSARIAL.md#47-tiempo-real), [§4.11](../TESTING-ADVERSARIAL.md#411-papelera-automatizaciones-y-recurrencias), [§4.13](../TESTING-ADVERSARIAL.md#413-repositorio-entorno-e-interfaz) y [§5](../TESTING-ADVERSARIAL.md#5-criterio-de-salida-por-fase).

> Plan de ejecución, no fuente normativa. Si contradice el PRD, gana el PRD; en lo técnico, el TRD. Ciclo de cada tarea y reglas: [README del plan](./README.md).

## §0. Cómo se usa

- No se empieza la primera tarea sin F0 cerrada (§1).
- Los hitos van en orden: el 1 deja el núcleo y la API; el 2, la web; el 3, el tiempo real; el 4, móvil, accesibilidad y el cierre. Dentro de un hito, las tareas van en orden salvo lo que permita su «Depende de».
- Cada hito se trabaja en `fase-1/hito-M`, creada desde `develop`; al cumplir su «Listo cuando» se fusiona a `develop` y la rama se borra.
- El «Commit» de cada tarea es la cabecera propuesta; el cuerpo y los pies se escriben al commitear, con lo que de verdad se hizo.
- Lo que no pueda hacerse como dicen el PRD, el TRD o este plan se anota en §9 antes de implementarlo.

## §1. Prerrequisitos

- [ ] F0 cerrada: F0-T23 hecha, `develop` fusionada a `main` y casilla F0 de [PRD §22](../PRD.md#22-checklist-de-salida) marcada.
- [ ] Todos los tests con fase F0 en verde sobre `develop`, en el contenedor y en la CI.
- [ ] Existen de F0 y este plan los amplía: el mundo de pruebas `core/test/fixtures/world.ts` con `FOC` y `OTR`, `can()` con grants, el outbox de eventos, el router tRPC, el worker con canales `ws:` y `user:`, `/me` y «Compartido conmigo» mínimos (DP-14), la web base con `messages/es.json` y los tokens de color, los E2E con Playwright y axe y la semilla.
- [ ] Codex disponible en el equipo del autor con sesión iniciada.

## §2. Decisiones ya cerradas que el plan aplica

| Decisión | Referencia |
|---|---|
| Owner, admin y member crean y renombran estructura; columnas, archivar y borrar son de owner y admin; los proyectos no se borran y tableros y carpetas solo se borran vacíos. | [DP-02, DP-17](../PRD.md#23-decisiones-de-producto) · [D27](../TRD.md#15-decisiones) |
| Fechas con hora opcional y sin zona; «hoy» según la zona horaria de la cuenta, calculado en el servidor. | [DP-03](../PRD.md#23-decisiones-de-producto) · [D25](../TRD.md#15-decisiones) |
| Subtareas de un solo nivel, vistas dentro del padre. | [DP-04](../PRD.md#23-decisiones-de-producto) · [D26](../TRD.md#15-decisiones) |
| Enlace canónico `/t/<clave>`; UUID v7 interno y clave pública por workspace, estable al transferir. | [DP-09](../PRD.md#23-decisiones-de-producto) · [D11](../TRD.md#15-decisiones) |
| Los grants de un guest se suman: basta que uno autorice la acción; membresía con un rol y grants solo para guests. | [DP-12](../PRD.md#23-decisiones-de-producto) · [D9](../TRD.md#15-decisiones) |
| `/me` mínima existe desde F0; F1 la completa. | [DP-14](../PRD.md#23-decisiones-de-producto) |
| Interfaz en español primero con `next-intl`. | [DP-15](../PRD.md#23-decisiones-de-producto) · [D14](../TRD.md#15-decisiones) |
| Vista de papelera mínima en F1 (lista y «Restaurar»); purga y «Eliminar para siempre» en F3. Papelera con `deleted_at`. | [DP-18](../PRD.md#23-decisiones-de-producto) · [D12](../TRD.md#15-decisiones) |
| tRPC como única API. | [D7](../TRD.md#15-decisiones) |
| Cada mutación emite su evento por el outbox. | [D8](../TRD.md#15-decisiones) |
| `pragmatic-drag-and-drop` y menú «Mover a» para teclado. | [D13](../TRD.md#15-decisiones) |
| `Temporal` nativo para fechas y zonas. | [D15](../TRD.md#15-decisiones) |
| Tests con PGlite en `core` y API; Postgres de compose con base efímera para el worker. | [D17, D29](../TRD.md#15-decisiones) |
| Límite de tasa en memoria con `rate-limiter-flexible` por sesión y socket. | [D19](../TRD.md#15-decisiones) |
| Reconexión por `since` con ventana por `created_at` y deduplicación en el cliente; `resync` como salida. | [D23](../TRD.md#15-decisiones) |

## §3. Hitos

| Hito | Tareas | Rama |
|---|---|---|
| 1 · Estructura y tareas en el núcleo | T01–T10 | `fase-1/hito-1` |
| 2 · Tablero, lista y Mis tareas en la web | T11–T18b | `fase-1/hito-2` |
| 3 · Tiempo real | T19–T22 | `fase-1/hito-3` |
| 4 · Móvil, accesibilidad y cierre | T23–T26 | `fase-1/hito-4` |

### Hito 1 · Estructura y tareas en el núcleo

**Objetivo:** que `core` y el router tRPC creen, editen, muevan, transfieran y envíen a la papelera estructura y tareas con los permisos de rol y de grant.

#### F1-T01 · Esquema de trabajo
- [x] Hecha
- **Hace:** tablas `projects`, `folders`, `boards`, `columns`, `tasks` (fechas `date` + `time` opcional, `parent_id` con trigger de un solo nivel), `task_assignees`, `tags`, `task_tags`, `checklists`, `checklist_items` ([TRD §5](../TRD.md#5-modelo-de-datos)). Amplía el mundo de pruebas con proyectos, tableros y tareas en `FOC` y `OTR`. Fechas sin zona (D25) y trigger de un solo nivel (D26).
- **Tests primero:** `tasks.subtask-single-level` (nivel de base).
- **Commit:** `feat(db): 🗃️ esquema de proyectos, carpetas, tableros, columnas y tareas`

#### F1-T02 · Casos de uso de estructura
- [x] Hecha
- **Hace:** crear y renombrar proyectos, carpetas, tableros y tags (owner, admin y member); archivar y desarchivar proyectos y borrar tableros o carpetas vacíos (owner y admin); un tablero nuevo nace con columnas por defecto de cada categoría. Reparto de roles según D27.
- **Tests primero:** `can.member-creates-structure-not-manages`, `can.guest-edit-cannot-create-structure`, `idor.board-in-folder-of-other-project`.
- **Commit:** `feat(core): 👔 crear, archivar y borrar estructura según rol`

#### F1-T03 · Columnas
- [x] Hecha
- **Hace:** crear, renombrar, reordenar, cambiar categoría y borrar columnas; borrar una con tareas exige columna destino ([FLUJO §7](../FLUJO.md#7-tablero)). Orden de columnas por `fractional-indexing`.
- **Tests primero:** `race.move-and-delete-column-concurrently`, `can.system-bypasses` (mover las tareas de la columna borrada como actor `system` deja `actor_client = 'system'`).
- **Commit:** `feat(core): ✨ gestionar columnas con destino obligatorio al borrar`

#### F1-T04 · Crear y editar tareas y subtareas
- [x] Hecha
- **Hace:** crear con clave correlativa (`next_task_number` con bloqueo de fila), editar título, descripción, prioridad, fechas y estimación, crear subtareas; límites de longitud por grafema. La subtarea queda en el mismo tablero que su padre.
- **Tests primero:** `race.concurrent-create-numbers-unique`, `idor.subtask-parent-from-other-board`, `tasks.subtask-single-level` (caso de uso), `adv.unicode.titles` (límites).
- **Commit:** `feat(core): ✨ crear y editar tareas con clave correlativa y subtareas`

#### F1-T05 · Asignados, tags y checklists
- [x] Hecha
- **Hace:** asignar y desasignar (solo personas con acceso a la tarea), añadir y quitar tags, checklists e ítems. Los ítems de checklist se resuelven siempre desde su tarea.
- **Tests primero:** `idor.set-assignees-non-member`, `idor.checklist-item-of-other-task`.
- **Commit:** `feat(core): ✨ asignados, tags y checklists de tareas`

#### F1-T06 · Mover y transferir
- [x] Hecha
- **Hace:** mover dentro del tablero con `fractional-indexing` (una sola fila escrita) y transferir a otro tablero o proyecto conservando clave, subtareas, asignados, tags, checklists y comentarios; transferir exige escritura en origen y destino. Un destino ajeno responde `NotFound`, igual que uno inexistente.
- **Tests primero:** `idor.move-task-of-other-workspace-by-key-and-uuid`, `idor.move-to-column-of-other-board`, `idor.transfer-to-board-of-other-workspace`, `race.concurrent-moves-same-slot`, `race.transfer-and-move-concurrently`, `race.property-random-interleaving`; además, `race.move-and-delete-column-concurrently` (F1-T03) pasa a usar `moveTask` en vez de la escritura directa.
- **Commit:** `feat(core): ✨ mover tareas por posición y transferirlas entre tableros`

#### F1-T07 · Papelera: enviar y restaurar
- [x] Hecha
- **Hace:** `deleted_at` en tarea y subtareas, restaurar juntas (a la primera columna si la original ya no existe), y exclusión de la papelera en toda consulta de listado.
- **Tests primero:** `idor.restore-task-of-other-workspace`, `race.trash-and-restore-concurrently`, `trash.hidden-everywhere` (núcleo y API).
- **Commit:** `feat(core): ✨ enviar tareas a la papelera y restaurarlas`

#### F1-T08 · Grants sobre tareas reales
- [x] Hecha
- **Hace:** aplica `can()` con grants de proyecto y de tarea a todos los casos de uso de F1; operaciones por clave en el workspace del recurso aunque el activo sea otro ([PRD §5](../PRD.md#5-modelo-de-acceso)).
- **Tests primero:** `can.guest-project-view-grant-reads-tasks`, `can.guest-project-edit-grant-creates-tasks`, `can.guest-task-grant-covers-subtasks`, `can.guest-task-grant-does-not-read-board`, `can.guest-grants-accumulate`, `can.grant-on-foreign-workspace-resource-ignored`, `can.property-grant-monotonic`, `can.resource-workspace-not-active`, `escalation.guest-comment-grant-cannot-edit-title`, `escalation.guest-view-cannot-trash-or-transfer`, `escalation.guest-task-grant-cannot-list-board`, `escalation.key-enumeration-no-leak`.
- **Commit:** `feat(core): 🛂 aplicar grants de proyecto y tarea a cada operación`

#### F1-T09 · Consultas de lista y Mis tareas con zona horaria
- [x] Hecha
- **Hace:** listados de tablero y lista con filtros y orden; "Mis tareas" agrupada en Vencidas, Hoy, Esta semana y Sin fecha con la zona de la cuenta y la semana de lunes a domingo, incluyendo subtareas y excluyendo proyectos archivados. Hoy y esta semana se calculan en el servidor.
- **Tests primero:** `dates.today-uses-account-timezone`, `trash.hidden-everywhere` (casos de listado), `escalation.guest-task-grant-cannot-list-board` (con el listado del tablero; F1-T08 lo cubrió con lo que ya leía el tablero).
- **Commit:** `feat(core): ✨ listar tareas con filtros y zona horaria de la cuenta`

#### F1-T10 · Router tRPC de trabajo y límite por sesión
- [x] Hecha
- **Hace:** procedimientos de estructura, columnas y tareas; limitador por sesión; el servidor revalida todo id que llega de un arrastre. Procedimientos delgados sobre los casos de uso; el limitador es `rate-limiter-flexible` (D19).
- **Tests primero:** `api.rate-limit-per-session`, `dnd.drag-data-not-trusted` (por API), `escalation.guest-comment-grant-cannot-edit-title` (por tRPC directo; F1-T08 lo cubrió en el núcleo).
- **Commit:** `feat(api): ✨ router tRPC de estructura y tareas con límite por sesión`

**Listo cuando:** F1-T01 a F1-T10 marcadas; en verde los tests de §4.2, §4.3 y §4.4 del catálogo con fase F1 más `tasks.subtask-single-level`, `adv.unicode.titles`, `dates.today-uses-account-timezone`, `trash.hidden-everywhere` (núcleo y API), `api.rate-limit-per-session` y `dnd.drag-data-not-trusted` (API); por el router tRPC se crea, mueve, transfiere, envía a la papelera y restaura una tarea, y cada mutación deja su evento.

### Hito 2 · Tablero, lista y Mis tareas en la web

**Objetivo:** que en la web se navegue la estructura y se trabajen las tareas en tablero, lista, «Mis tareas», panel de tarea y papelera.

#### F1-T11 · Navegación y estructura en la web
- [x] Hecha
- **Hace:** barra lateral de escritorio y tablet con selector de workspace y árbol Proyecto → Carpeta → Tablero; crear, renombrar, archivar y borrar según rol ([DESIGN-SYSTEM §5](../DESIGN-SYSTEM.md#5-puntos-de-corte-y-estructura-de-la-app)). Árbol navegable por teclado; en tablet, barra reducida a iconos con nombre accesible.
- **Tests primero:** `can.member-creates-structure-not-manages` (E2E: controles visibles según rol), `a11y.axe-pages`.
- **Commit:** `feat(web): ✨ añadir barra lateral con workspaces y proyectos`

#### F1-T12 · Vista de tablero
- [x] Hecha
- **Hace:** columnas con cabecera, contador y "+ Tarea"; tarjeta según [DESIGN-SYSTEM §6](../DESIGN-SYSTEM.md#6-componentes) con huecos reservados y contador de subtareas; gestión de columnas para owner y admin. Los huecos reservados mantienen CLS < 0,1; los títulos se pintan como texto y aislados en bidi.
- **Tests primero:** `xss.title-rendered-as-text`, `adv.unicode.titles` (render aislado).
- **Commit:** `feat(web): 💄 vista de tablero con columnas, tarjetas y alta rápida`

#### F1-T13 · Arrastrar y soltar
- [x] Hecha
- **Hace:** `pragmatic-drag-and-drop` con auto-scroll, indicador de destino y movimiento optimista con reversión y toast ([DESIGN-SYSTEM §7](../DESIGN-SYSTEM.md#7-arrastre-y-teclado)).
- **Tests primero:** `dnd.drop-from-foreign-source-ignored`, `dnd.drag-data-not-trusted` (E2E).
- **Commit:** `feat(web): 🚸 arrastrar tarjetas entre columnas con movimiento optimista`

#### F1-T14 · Mover a y atajos de teclado
- [x] Hecha
- **Hace:** menú "Mover a" (botón `⋯`, `Shift+F10`, `M`), atajos con modificador y de una tecla desactivables en `/ajustes/atajos`, anuncios en la región `role="status"`. «Mover a» elige columna y posición desde ratón, táctil y teclado; los atajos de una tecla cumplen WCAG 2.1.4.
- **Tests primero:** `a11y.shortcuts-ignored-in-inputs`, `a11y.axe-pages`.
- **Commit:** `feat(web): ♿️ menú Mover a, atajos desactivables y anuncios accesibles`

#### F1-T15 · Tarea: panel y página
- [x] Hecha
- **Hace:** `/t/<clave>` como panel lateral en escritorio y página completa en móvil o por enlace ([FLUJO §9](../FLUJO.md#9-tarea)); edición de campos, fechas con hora opcional, descripción Markdown con vista previa sanitizada, subtareas, checklists, asignados y tags; cambio automático del workspace activo al abrir una tarea de otro. Markdown con `react-markdown` y `rehype-sanitize`.
- **Tests primero:** `xss.markdown-fixtures`, `can.resource-workspace-not-active` (E2E).
- **Commit:** `feat(web): ✨ panel y página de tarea con Markdown sanitizado`

#### F1-T16 · Vista de lista
- [x] Hecha
- **Hace:** lista virtualizada con TanStack Table, filtros y orden en la URL con `nuqs`. Virtualización con TanStack Virtual; los parámetros de la URL se validan y los inválidos se ignoran.
- **Tests primero:** `adv.url-filters-tampering`.
- **Commit:** `feat(web): ✨ vista de lista con filtros y orden compartibles por URL`

#### F1-T17 · Mis tareas
- [x] Hecha
- **Hace:** `/me` como inicio, con grupos plegables y estado vacío ([FLUJO §6](../FLUJO.md#6-mis-tareas)). Las subtareas muestran el título del padre y los grupos vacíos se ocultan.
- **Tests primero:** `dates.today-uses-account-timezone` (E2E con dos zonas), `trash.hidden-everywhere` (web).
- **Commit:** `feat(web): ✨ convertir Mis tareas en la pantalla de inicio`

#### F1-T18 · Transferir y papelera en la web
- [x] Hecha
- **Hace:** diálogo de transferencia ([FLUJO §10](../FLUJO.md#10-transferir)) con destinos filtrados por permiso; enviar a la papelera con toast "Deshacer" y aviso en `/t/<clave>` de una tarea en la papelera.
- **Tests primero:** `escalation.guest-view-cannot-trash-or-transfer` (E2E: controles ocultos y llamada directa rechazada), `trash.hidden-everywhere`.
- **Commit:** `feat(web): ✨ transferir tareas y enviarlas a la papelera con deshacer`

#### F1-T18b · Vista de papelera mínima
- [x] Hecha
- **Depende de:** F1-T07, F1-T18.
- **Hace:** `/w/<slug>/papelera` en la web según [FLUJO §11](../FLUJO.md#11-papelera) y [PRD §8.3](../PRD.md#83-papelera) (DP-18): lista de las tareas del workspace activo en la papelera que el actor puede leer hoy (permiso actual, sin contar el borrado), con clave, título, proyecto (solo si el actor puede leer el proyecto) y cuándo se envió, más recientes primero, y «Restaurar» donde puede escribir; estado vacío «La papelera está vacía». Consulta `trash.list` en `core` filtrada por `can()` y su procedimiento tRPC; textos en `messages/es.json`. Sin purga ni «Eliminar para siempre» (F3-T14).
- **Tests primero:** `trash.view-lists-only-readable`, `trash.hidden-everywhere` (la vista es el único listado que la muestra), `a11y.axe-pages` (la página nueva).
- **Commit:** `feat(web): ✨ mostrar la papelera con restaurar`

**Listo cuando:** F1-T11 a F1-T18b marcadas; los E2E en verde, entre ellos `a11y.axe-pages` en todas las páginas de F1 existentes, `xss.title-rendered-as-text`, `xss.markdown-fixtures`, `dnd.drop-from-foreign-source-ignored`, `dnd.drag-data-not-trusted`, `a11y.shortcuts-ignored-in-inputs`, `adv.url-filters-tampering`, `dates.today-uses-account-timezone`, `escalation.guest-view-cannot-trash-or-transfer`, `trash.hidden-everywhere` y `trash.view-lists-only-readable`; en el navegador se crea una tarea, se mueve por arrastre y por «Mover a», se transfiere, se envía a la papelera y se restaura desde `/w/<slug>/papelera`.

### Hito 3 · Tiempo real

**Objetivo:** que tablero y tarea se actualicen en vivo entre sesiones, con presencia, reconexión sin pérdidas y C1 medido.

#### F1-T19 · Canales de proyecto, tablero y tarea
- [x] Hecha
- **Hace:** canales `project:`, `board:` y `task:` autorizados por `core`; `recheckSubscriptions` ante pérdida de acceso con `unsubscribed`; límites de canales, tamaño, frecuencia e inactividad ([TRD §8](../TRD.md#8-tiempo-real)). Límites concretos: 50 canales por socket, 64 KB por mensaje y cierre tras 60 s sin ping.
- **Tests primero:** `ws.sub-unauthorized-channel-not-found`, `ws.sub-flood-limited-to-50`, `ws.message-over-64kb-closed`, `ws.binary-frame-closed`, `ws.unknown-message-type-closed`, `ws.idle-socket-closed-at-60s`, `realtime.revoke-closes-subscriptions`, `escalation.revoked-grant-mid-session`, `realtime.transfer-reaches-both-boards`.
- **Commit:** `feat(worker): 🛂 canales de proyecto, tablero y tarea con recomprobación`

#### F1-T20 · Presencia
- [x] Hecha
- **Hace:** presencia por canal en el worker y avatares "+N" en tablero y tarea, con un solo anuncio agrupado ([DESIGN-SYSTEM §9](../DESIGN-SYSTEM.md#9-tiempo-real-en-la-interfaz)). Mapa en memoria canal → personas; el `userId` sale del socket, nunca del mensaje.
- **Tests primero:** `ws.presence-spoof-user-id-ignored`.
- **Commit:** `feat(worker): ✨ presencia por canal con identidad tomada del socket`

#### F1-T21 · Cliente de tiempo real: reconexión y reconciliación
- [x] Hecha
- **Hace:** hook de WebSocket con reconexión exponencial, `since` con el id del último evento recibido, ventana por `created_at` y deduplicación (TRD §8, D23), `resync` (con `WS_PUBLIC_URL` en local, comprobado con dos ventanas sobre compose), invalidación de TanStack Query, reconciliación de cambios optimistas, chip "Reconectando…" y animación de recolocación. Los eventos se validan con Zod antes de aplicarse.
- **Tests primero:** `ws.since-with-foreign-event-id`, `ws.since-replay-abuse`, `ws.reconnect-out-of-order-commit`, `ws.event-payload-not-trusted-by-client`, `ws.reconnect-without-cursor-resyncs`, `realtime.workspace-deleted-replayed-on-reconnect`.
- **Commit:** `feat(web): 🧵 tiempo real con reconexión, puesta al día y deduplicación`

#### F1-T22 · Medición de C1
- [x] Hecha
- **Hace:** test de extremo a extremo con dos clientes reales y 100 operaciones que mide p95 de mutación a evento ([PRD §19.1](../PRD.md#191-criterios-de-éxito)). Un cliente es HTTP y el otro WebSocket; el test falla si el p95 supera 500 ms.
- **Tests primero:** `ws.latency-p95-under-500ms`.
- **Commit:** `test(worker): ✅ medir latencia p95 de mutación a evento`

**Listo cuando:** F1-T19 a F1-T22 marcadas; en verde todos los tests de §4.7 del catálogo con fase F1, `escalation.revoked-grant-mid-session` y `ws.latency-p95-under-500ms` (C1, p95 < 500 ms); con dos ventanas sobre compose, un movimiento en una aparece en la otra sin recargar, y tras cortar y recuperar la red la segunda se pone al día sola.

### Hito 4 · Móvil, accesibilidad y cierre

**Objetivo:** que F1 funcione en móvil y con tema oscuro, con C4 y C5 verificados y la fase cerrada.

#### F1-T23 · Diseño móvil
- [x] Hecha
- **Hace:** a menos de 768 px, una columna por pantalla con `scroll-snap`, navegación inferior (Tablero, Lista, Yo), hojas inferiores y arrastre táctil; sin scroll horizontal de página ([DESIGN-SYSTEM §5](../DESIGN-SYSTEM.md#5-puntos-de-corte-y-estructura-de-la-app)). La siguiente columna asoma y hay puntos de paginación; la navegación inferior respeta la safe-area.
- **Tests primero:** `mobile.touch-targets-min-size`, `a11y.axe-pages` (375, 412 y 768 px).
- **Nota:** la emulación de Chromium no inicia un arrastre con la pulsación larga, ni en una página mínima. El E2E arrastra con el puntero sobre la disposición de móvil; el gesto con el dedo se comprueba en F1-T26 (§4, hallazgo 6).
- **Commit:** `feat(web): 📱 mostrar una columna por pantalla en móvil`

#### F1-T24 · Tema oscuro y movimiento reducido
- [x] Hecha
- **Hace:** tema oscuro completo y la regla única de `prefers-reduced-motion` ([DESIGN-SYSTEM §8](../DESIGN-SYSTEM.md#8-movimiento)). Con movimiento reducido solo quedan cambios de opacidad breves.
- **Tests primero:** `a11y.contrast-tokens` (pares oscuros en pantalla), `a11y.axe-pages` (oscuro).
- **Commit:** `feat(web): 💫 tema oscuro y respeto a prefers-reduced-motion`

#### F1-T25 · Semilla con tareas, Lighthouse y C5
- [x] Hecha
- **Hace:** semilla con proyectos y tareas de ejemplo, Lighthouse CI con accesibilidad ≥ 95, y lista de comprobación de C5 del README, ensayada en un clon limpio (la prueba con una persona externa cierra C5 en F1-T26).
- **Tests primero:** `seed.refuses-production` (con los datos nuevos).
- **Nota:** los pasos de arranque del README se ensayaron el 2026-12-23 en un clon limpio, con las imágenes ya descargadas: unos 90 s hasta la app y el worker sanos.
- **Commit:** `chore(db): 🌱 semilla con tareas de ejemplo y Lighthouse en CI`

#### F1-T26 · Cierre de la fase 1
- [x] Hecha, salvo las dos pruebas del autor, que las deja para el final del plan (DV-F1-02): el teléfono real (C4, hallazgo 6) y la persona externa con el README (C5). **Sesión de ataque (2026-12-23)** sobre una instancia propia: 47 llamadas a la API con seis atacantes (anónimo, cuenta ajena, guest que ve, guest de una tarea, guest que edita y member), referencias cruzadas entre workspaces, texto y formas hostiles, canales del socket y altas simultáneas. Tres hallazgos, arreglados y con test: una descripción de 20 KB tumbaba el servidor web y otra lo ocupaba más de 20 s (`adv.markdown-bombs`), y una ruta mal codificada respondía 500 (`adv.malformed-url-not-found`).
- **Hace:** todos los tests de F0 y F1 en verde; C1, C4 y C5 verificados (incluidas la prueba en un teléfono real y la del README con una persona externa); sesión de ataque manual con sus hallazgos como tests. C4 se comprueba también en emulación de Pixel 7 e iPhone SE.
- **Tests primero:** los que salgan de la sesión manual.
- **Commit:** `test(web): ✅ cerrar F1 con criterios 1, 4 y 5 y el ataque manual`

**Listo cuando:** F1-T23 a F1-T26 marcadas; `mobile.touch-targets-min-size` y `a11y.axe-pages` en verde a 375, 412 y 768 px en claro y oscuro, `a11y.contrast-tokens` y `seed.refuses-production` en verde; Lighthouse CI con accesibilidad ≥ 95; la checklist de §5 completa.

## §4. Hallazgos conocidos

Ninguna hipótesis del [TRD §16](../TRD.md#16-hipótesis-por-verificar) se verifica en F1.

| # | Hallazgo | Cómo se verifica | Tarea |
|---|---|---|---|
| 1 | Revisión de F0-T04b: la vista de papelera necesita una entrada visible desde la navegación del workspace; si no, quien perdió el «Deshacer» y no recuerda la clave sigue sin llegar a ella (motivo de DP-18). | Entrada en la navegación del workspace en [FLUJO §11](../FLUJO.md#11-papelera) y un E2E que recupera una tarea sin conocer la URL ni la clave. | F1-T18b (resuelto) |
| 2 | Revisión de F0-T07: el TRD §6 no define `project.write`, y `can()` hoy se lo da a un guest con grant `edit` de proyecto. PRD §5.2 le deja crear tareas, pero no tocar ajustes del proyecto. Hay que fijar qué acción exige crear una tarea y qué cubre `project.write` (anotarlo en TRD §6). | `can.guest-project-edit-grant-creates-tasks` y un caso de que el guest no cambia el proyecto. | F1-T04 (resuelto) |
| 3 | F1-T21: el [FLUJO §7](../FLUJO.md) dice que sin conexión las mutaciones se desactivan con explicación. Hoy sale «Reconectando…» y cada cambio que falla lo explica con «Reintentar», pero los controles siguen activos: desactivarlos cortaría a quien está escribiendo y dejaría la app en solo lectura si solo falla el tiempo real. | **Resuelto** (decisión del autor, 2026-12-23): los controles siguen activos y se cambia el FLUJO. | F1-T26 |
| 4 | F1-T21: el FLUJO («Estados comunes») pide una hoja «Vuelve a entrar» que conserve la ruta y el borrador al caducar la sesión. Hoy el chip lo avisa sin tocar el borrador y su enlace conserva la ruta, pero al seguirlo el borrador se pierde. | **Resuelto**: `ui.sign-in-again-keeps-draft` (TRD D68). | F1-T26 |
| 5 | F1-T21: el límite por IP de Better Auth cuenta los intentos seguidos y solo vuelve a cero tras 60 s sin ninguno. Los «10 por minuto» de entradas y altas ([TRD](../TRD.md), D19) pueden bloquear a una oficina con una sola IP sin que nadie pase de ese ritmo. | **Resuelto**: `auth.rate-limit-sign-in`, con 25 intentos a un ritmo menor que el límite (TRD D69). | F1-T26 |
| 6 | F1-T23: el arrastre con el dedo (pulsación larga) no se puede automatizar en la emulación de Chromium; el E2E cubre el arrastre con puntero a 375 px. | En la prueba con un teléfono real: la pulsación larga levanta la tarjeta sin abrir el menú del enlace ni seleccionar texto, el borde trae la columna siguiente y se suelta en ella. | F1-T26 |

## §5. Checklist de salida

- [x] C1 verificado: `ws.latency-p95-under-500ms` en verde ([PRD §19.1](../PRD.md#191-criterios-de-éxito)).
- [ ] C4 verificado: Playwright con Pixel 7 e iPhone SE, Lighthouse CI con accesibilidad ≥ 95 y cero violaciones de axe, hechos. **Pendiente del autor:** prueba manual en un teléfono real.
- [ ] C5 verificado: una persona externa levanta el proyecto con Docker en menos de 10 minutos siguiendo la lista de comprobación del README. **Pendiente del autor.**
- [x] Todos los tests con fase F0 y F1 del [catálogo](../TESTING-ADVERSARIAL.md#5-criterio-de-salida-por-fase) en verde, sin ninguno desactivado ni pendiente.
- [x] Hallazgos de §4 resueltos, salvo el 6, que es la prueba del autor en un teléfono real.
- [x] Revisión de seguridad de §6 marcada.
- [x] Sesión de ataque manual hecha y sus hallazgos en el catálogo como tests.
- [x] Documentación sincronizada con lo construido (PRD, TRD, FLUJO, DESIGN-SYSTEM, README y este plan).
- [ ] Casilla F1 de [PRD §22](../PRD.md#22-checklist-de-salida) marcada en el commit de cierre; después, `develop` se fusiona a `main` ([cierre](./README.md#cierre-de-un-hito-y-de-una-fase)).

## §6. Revisión de seguridad (control → test)

| Control | Norma | Test |
|---|---|---|
| Sin acceso, el recurso no existe: `NOT_FOUND` igual que uno inexistente, también por clave o UUID | [PRD §5.4](../PRD.md#54-verificación), [TRD §6](../TRD.md#6-permisos) | `escalation.key-enumeration-no-leak`, `idor.move-task-of-other-workspace-by-key-and-uuid`, `idor.restore-task-of-other-workspace` |
| Member crea y renombra estructura pero no la gestiona; un guest nunca crea estructura | [PRD §5.1](../PRD.md#51-membresía-cuenta--workspace-un-rol), [§5.2](../PRD.md#52-grant-guest--recurso--nivel) | `can.member-creates-structure-not-manages`, `can.guest-edit-cannot-create-structure` |
| Alcance de los grants de proyecto y tarea, y suma de grants | [PRD §5.2–§5.4](../PRD.md#53-alcance-de-un-grant) | `can.guest-project-view-grant-reads-tasks`, `can.guest-project-edit-grant-creates-tasks`, `can.guest-task-grant-covers-subtasks`, `can.guest-task-grant-does-not-read-board`, `can.guest-grants-accumulate`, `can.property-grant-monotonic` |
| Un grant sobre un recurso de otro workspace no da acceso | [PRD §5.4](../PRD.md#54-verificación) | `can.grant-on-foreign-workspace-resource-ignored` |
| Un guest no sube de nivel: comentar no edita, ver no envía a la papelera ni transfiere, un grant de tarea no lista el tablero | [PRD §5.2](../PRD.md#52-grant-guest--recurso--nivel), [§5.3](../PRD.md#53-alcance-de-un-grant) | `escalation.guest-comment-grant-cannot-edit-title`, `escalation.guest-view-cannot-trash-or-transfer`, `escalation.guest-task-grant-cannot-list-board` |
| Permisos en el workspace del recurso, no en el activo | [PRD §5.5](../PRD.md#55-workspace-del-recurso-y-workspace-activo) | `can.resource-workspace-not-active` |
| Ids anidados y destinos resueltos desde la base; un destino ajeno es `NotFound` | [TRD §6](../TRD.md#6-permisos) | `idor.move-to-column-of-other-board`, `idor.transfer-to-board-of-other-workspace`, `idor.set-assignees-non-member`, `idor.subtask-parent-from-other-board`, `idor.board-in-folder-of-other-project`, `idor.checklist-item-of-other-task` |
| `system` salta `can()` pero queda registrado | [TRD §6](../TRD.md#6-permisos) | `can.system-bypasses` |
| Operaciones concurrentes sin claves repetidas ni estados inválidos | [TRD §5](../TRD.md#5-modelo-de-datos) | `race.concurrent-create-numbers-unique`, `race.concurrent-moves-same-slot`, `race.move-and-delete-column-concurrently`, `race.transfer-and-move-concurrently`, `race.trash-and-restore-concurrently`, `race.property-random-interleaving` |
| La papelera no aparece en ningún listado; su vista solo muestra lo legible y «Restaurar» donde se escribe | [PRD §8.3](../PRD.md#83-papelera) | `trash.hidden-everywhere`, `trash.view-lists-only-readable` |
| Títulos como texto y Markdown sanitizado | [PRD §18](../PRD.md#18-requisitos-no-funcionales) | `xss.title-rendered-as-text`, `xss.markdown-fixtures`, `adv.unicode.titles` |
| Datos del cliente no fiables: arrastre y filtros de la URL se revalidan | [TRD §6](../TRD.md#6-permisos) | `dnd.drag-data-not-trusted`, `dnd.drop-from-foreign-source-ignored`, `adv.url-filters-tampering` |
| Límite de tasa por sesión en tRPC | [TRD §15 D19](../TRD.md#15-decisiones) | `api.rate-limit-per-session` |
| Handshake del WebSocket: origen, ruta y sesión leída de la base (de F0, que F1 amplía con los canales nuevos) | [TRD §8](../TRD.md#8-tiempo-real) | `ws.cross-origin-upgrade-rejected`, `ws.upgrade-on-wrong-path-rejected`, `ws.cookie-stolen-but-session-revoked` |
| Cada suscripción la autoriza `core`; canales ajenos responden `not_found` | [TRD §8](../TRD.md#8-tiempo-real) | `ws.sub-unauthorized-channel-not-found`, `ws.user-channel-not-spoofable`, `ws.guest-cannot-sub-workspace-channel` |
| Límites del socket: canales, tamaño, tipo de trama, mensajes desconocidos e inactividad | [TRD §8](../TRD.md#8-tiempo-real) | `ws.sub-flood-limited-to-50`, `ws.message-over-64kb-closed`, `ws.binary-frame-closed`, `ws.unknown-message-type-closed`, `ws.idle-socket-closed-at-60s` |
| Perder el acceso corta las suscripciones en el acto | [PRD §9](../PRD.md#9-tiempo-real), [TRD §8](../TRD.md#8-tiempo-real) | `realtime.revoke-closes-subscriptions`, `escalation.revoked-grant-mid-session`, `realtime.transfer-reaches-both-boards`, `realtime.workspace-deleted-replayed-on-reconnect` |
| Presencia con la identidad del socket | [TRD §8](../TRD.md#8-tiempo-real) | `ws.presence-spoof-user-id-ignored` |
| Reconexión sin eventos de otros canales ni pérdidas | [TRD §8](../TRD.md#8-tiempo-real), [D23](../TRD.md#15-decisiones) | `ws.since-with-foreign-event-id`, `ws.since-replay-abuse`, `ws.reconnect-out-of-order-commit`, `ws.reconnect-without-cursor-resyncs` |
| El cliente valida los eventos antes de aplicarlos | [TRD §8](../TRD.md#8-tiempo-real) | `ws.event-payload-not-trusted-by-client` |

**Verificada el 2026-12-23** (F1-T26): cada test existe y está en verde.


## §9. Desvíos

| ID | Fecha | Documento y sección | Qué dice | Qué se hace | Por qué | Documento a corregir |
|---|---|---|---|---|---|---|
| DV-F1-01 | 2026-12-22 | Este plan, §1 | F1 empieza con F0 cerrada y `develop` fusionada a `main`. | F1 empieza desde `develop` con F0-T23 hecha; `develop` se fusiona a `main` cuando el autor complete F0-T22 en Coolify. | F0-T22 depende de cuentas del autor (VPS, dominio, Resend); todo lo demás de F0 está hecho y en verde, y F1 no depende del despliegue. | Ninguno: se cumple al fusionar. |
| DV-F1-02 | 2026-12-23 | [Plan](./README.md#cierre-de-un-hito-y-de-una-fase) y §5 | No se empieza una fase sin cerrar la anterior. | F2 empieza con F1 terminada salvo la prueba en un teléfono real y la de la persona externa; la casilla F1 del PRD §22 sigue sin marcar. | El autor hará sus pruebas al final, una a una; nada de F2 depende de ellas. | Ninguno: se cumple al hacerlas. |
