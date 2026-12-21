# Plan F1 · Tareas y Kanban en tiempo real

> Objetivo ([PRD §8](../PRD.md#8-fases-de-entrega)): proyectos, carpetas, tableros, columnas, tareas con clave, subtareas, asignados, tags, checklists, mover, transferir y papelera; vistas de tablero, lista y "Mis tareas"; arrastre, "Mover a" y atajos; tiempo real con presencia y reconexión; móvil primero. Cierra los criterios 1, 4 y 5. Ciclo de cada tarea: [README del plan](./README.md).

| Hito | Tareas | Rama |
|---|---|---|
| 1 · Estructura y tareas en el núcleo | T01–T10 | `fase-1/hito-1` |
| 2 · Tablero, lista y Mis tareas en la web | T11–T18 | `fase-1/hito-2` |
| 3 · Tiempo real | T19–T22 | `fase-1/hito-3` |
| 4 · Móvil, accesibilidad y cierre | T23–T26 | `fase-1/hito-4` |

---

## Hito 1 · Estructura y tareas en el núcleo

### F1-T01 · Esquema de trabajo
- [ ] Hecha
- **Hito:** 1.
- **Hace:** tablas `projects`, `folders`, `boards`, `columns`, `tasks` (fechas `date` + `time` opcional, `parent_id` con trigger de un solo nivel), `task_assignees`, `tags`, `task_tags`, `checklists`, `checklist_items` ([TRD §5](../TRD.md#5-modelo-de-datos)). Amplía el mundo de pruebas con proyectos, tableros y tareas en `FOC` y `OTR`.
- **Tests primero:** `tasks.subtask-single-level` (nivel de base).
- **Commit:**
  ```
  feat(db): 🗃️ esquema de proyectos, carpetas, tableros, columnas y tareas

  - Fechas como date más time opcional, sin zona (TRD D25).
  - Trigger que impide subtareas de subtareas (D26).
  - Mundo de pruebas ampliado con estructura y tareas en dos workspaces.

  Tests: tasks.subtask-single-level
  Revisión: Codex (…)
  Refs: F1-T01
  ```

### F1-T02 · Casos de uso de estructura
- [ ] Hecha
- **Hito:** 1.
- **Hace:** crear y renombrar proyectos, carpetas, tableros y tags (owner, admin y member); archivar y desarchivar proyectos y borrar tableros o carpetas vacíos (owner y admin); un tablero nuevo nace con columnas por defecto de cada categoría.
- **Tests primero:** `can.member-creates-structure-not-manages`, `can.guest-edit-cannot-create-structure`, `idor.board-in-folder-of-other-project`.
- **Commit:**
  ```
  feat(core): 👔 crear, archivar y borrar estructura según rol

  - Member crea y renombra proyectos, carpetas, tableros y tags (D27).
  - Archivar y borrar vacíos queda para owner y admin.
  - Un tablero nuevo trae columnas de las cuatro categorías.

  Tests: can.member-creates-structure-not-manages, can.guest-edit-cannot-create-structure,
    idor.board-in-folder-of-other-project
  Revisión: Codex (…)
  Refs: F1-T02
  ```

### F1-T03 · Columnas
- [ ] Hecha
- **Hito:** 1.
- **Hace:** crear, renombrar, reordenar, cambiar categoría y borrar columnas; borrar una con tareas exige columna destino ([FLUJO §7](../FLUJO.md#7-tablero)).
- **Tests primero:** `race.move-and-delete-column-concurrently`, `can.system-bypasses` (mover las tareas de la columna borrada como actor `system` deja `actor_client = 'system'`).
- **Commit:**
  ```
  feat(core): ✨ gestionar columnas con destino obligatorio al borrar

  - Orden por fractional-indexing y categoría en cada columna.
  - Borrar una columna con tareas las mueve a la columna destino elegida.

  Tests: race.move-and-delete-column-concurrently, can.system-bypasses
  Revisión: Codex (…)
  Refs: F1-T03
  ```

### F1-T04 · Crear y editar tareas y subtareas
- [ ] Hecha
- **Hito:** 1.
- **Hace:** crear con clave correlativa (`next_task_number` con bloqueo de fila), editar título, descripción, prioridad, fechas y estimación, crear subtareas; límites de longitud por grafema.
- **Tests primero:** `race.concurrent-create-numbers-unique`, `idor.subtask-parent-from-other-board`, `tasks.subtask-single-level` (caso de uso), `adv.unicode.titles` (límites).
- **Commit:**
  ```
  feat(core): ✨ crear y editar tareas con clave correlativa y subtareas

  - Clave FOC-N única por workspace aun con creaciones concurrentes.
  - Subtareas de un nivel en el mismo tablero que el padre.
  - Límites de longitud medidos en grafemas.

  Tests: race.concurrent-create-numbers-unique, idor.subtask-parent-from-other-board,
    tasks.subtask-single-level, adv.unicode.titles
  Revisión: Codex (…)
  Refs: F1-T04
  ```

### F1-T05 · Asignados, tags y checklists
- [ ] Hecha
- **Hito:** 1.
- **Hace:** asignar y desasignar (solo personas con acceso a la tarea), añadir y quitar tags, checklists e ítems.
- **Tests primero:** `idor.set-assignees-non-member`, `idor.checklist-item-of-other-task`.
- **Commit:**
  ```
  feat(core): ✨ asignados, tags y checklists de tareas

  - Solo se asigna a personas que pueden leer la tarea.
  - Ítems de checklist resueltos siempre desde su tarea.

  Tests: idor.set-assignees-non-member, idor.checklist-item-of-other-task
  Revisión: Codex (…)
  Refs: F1-T05
  ```

### F1-T06 · Mover y transferir
- [ ] Hecha
- **Hito:** 1.
- **Hace:** mover dentro del tablero con `fractional-indexing` (una sola fila escrita) y transferir a otro tablero o proyecto conservando clave, subtareas, asignados, tags, checklists y comentarios; transferir exige escritura en origen y destino.
- **Tests primero:** `idor.move-task-of-other-workspace-by-key-and-uuid`, `idor.move-to-column-of-other-board`, `idor.transfer-to-board-of-other-workspace`, `race.concurrent-moves-same-slot`, `race.transfer-and-move-concurrently`, `race.property-random-interleaving`.
- **Commit:**
  ```
  feat(core): ✨ mover tareas por posición y transferirlas entre tableros

  - Mover escribe una sola fila con fractional-indexing.
  - Transferir conserva clave y contenido y exige escritura en origen y destino.
  - Un destino ajeno responde NotFound, igual que uno inexistente.

  Tests: idor.move-task-of-other-workspace-by-key-and-uuid, idor.move-to-column-of-other-board,
    idor.transfer-to-board-of-other-workspace, race.concurrent-moves-same-slot,
    race.transfer-and-move-concurrently, race.property-random-interleaving
  Revisión: Codex (…)
  Refs: F1-T06
  ```

### F1-T07 · Papelera: enviar y restaurar
- [ ] Hecha
- **Hito:** 1.
- **Hace:** `deleted_at` en tarea y subtareas, restaurar juntas (a la primera columna si la original ya no existe), y exclusión de la papelera en toda consulta de listado.
- **Tests primero:** `idor.restore-task-of-other-workspace`, `race.trash-and-restore-concurrently`, `trash.hidden-everywhere` (núcleo y API).
- **Commit:**
  ```
  feat(core): ✨ enviar tareas a la papelera y restaurarlas

  - Papelera con deleted_at; restaurar vuelve a la columna original o a la primera.
  - Ninguna consulta de listado devuelve tareas en la papelera.

  Tests: idor.restore-task-of-other-workspace, race.trash-and-restore-concurrently,
    trash.hidden-everywhere
  Revisión: Codex (…)
  Refs: F1-T07
  ```

### F1-T08 · Grants sobre tareas reales
- [ ] Hecha
- **Hito:** 1.
- **Hace:** aplica `can()` con grants de proyecto y de tarea a todos los casos de uso de F1; operaciones por clave en el workspace del recurso aunque el activo sea otro ([PRD §6](../PRD.md#6-modelo-de-acceso)).
- **Tests primero:** `can.guest-project-view-grant-reads-tasks`, `can.guest-project-edit-grant-creates-tasks`, `can.guest-task-grant-covers-subtasks`, `can.guest-task-grant-does-not-read-board`, `can.guest-grants-accumulate`, `can.grant-on-foreign-workspace-resource-ignored`, `can.property-grant-monotonic`, `can.resource-workspace-not-active`, `escalation.guest-comment-grant-cannot-edit-title`, `escalation.guest-view-cannot-trash-or-transfer`, `escalation.guest-task-grant-cannot-list-board`, `escalation.key-enumeration-no-leak`.
- **Commit:**
  ```
  feat(core): 🛂 aplicar grants de proyecto y tarea a cada operación

  - Guests leen y escriben según su grant; un grant de tarea no abre el tablero.
  - Las claves se resuelven en el workspace del recurso, no en el activo.
  - Enumerar claves ajenas responde igual que claves inexistentes.

  Tests: can.guest-project-view-grant-reads-tasks, can.guest-project-edit-grant-creates-tasks,
    can.guest-task-grant-covers-subtasks, can.guest-task-grant-does-not-read-board,
    can.guest-grants-accumulate, can.grant-on-foreign-workspace-resource-ignored,
    can.property-grant-monotonic, can.resource-workspace-not-active,
    escalation.guest-comment-grant-cannot-edit-title, escalation.guest-view-cannot-trash-or-transfer,
    escalation.guest-task-grant-cannot-list-board, escalation.key-enumeration-no-leak
  Revisión: Codex (…)
  Refs: F1-T08
  ```

### F1-T09 · Consultas de lista y Mis tareas con zona horaria
- [ ] Hecha
- **Hito:** 1.
- **Hace:** listados de tablero y lista con filtros y orden; "Mis tareas" agrupada en Vencidas, Hoy, Esta semana y Sin fecha con la zona de la cuenta y la semana de lunes a domingo, incluyendo subtareas y excluyendo proyectos archivados.
- **Tests primero:** `dates.today-uses-account-timezone`, `trash.hidden-everywhere` (casos de listado).
- **Commit:**
  ```
  feat(core): ✨ listar tareas con filtros y zona horaria de la cuenta

  - Hoy y esta semana calculados en el servidor con la zona de la cuenta.
  - Mis tareas incluye subtareas asignadas y excluye proyectos archivados.

  Tests: dates.today-uses-account-timezone, trash.hidden-everywhere
  Revisión: Codex (…)
  Refs: F1-T09
  ```

### F1-T10 · Router tRPC de trabajo y límite por sesión
- [ ] Hecha
- **Hito:** 1.
- **Hace:** procedimientos de estructura, columnas y tareas; limitador por sesión; el servidor revalida todo id que llega de un arrastre.
- **Tests primero:** `api.rate-limit-per-session`, `dnd.drag-data-not-trusted` (por API).
- **Commit:**
  ```
  feat(api): ✨ router tRPC de estructura y tareas con límite por sesión

  - Procedimientos delgados sobre los casos de uso de F1.
  - rate-limiter-flexible por sesión en tRPC (D19).

  Tests: api.rate-limit-per-session, dnd.drag-data-not-trusted
  Revisión: Codex (…)
  Refs: F1-T10
  ```

---

## Hito 2 · Tablero, lista y Mis tareas en la web

### F1-T11 · Navegación y estructura en la web
- [ ] Hecha
- **Hito:** 2.
- **Hace:** barra lateral de escritorio y tablet con selector de workspace y árbol Proyecto → Carpeta → Tablero; crear, renombrar, archivar y borrar según rol ([DESIGN-SYSTEM §5](../DESIGN-SYSTEM.md#5-puntos-de-corte-y-estructura-de-la-app)).
- **Tests primero:** `can.member-creates-structure-not-manages` (E2E: controles visibles según rol), `a11y.axe-pages`.
- **Commit:**
  ```
  feat(web): ✨ añadir barra lateral con workspaces y proyectos

  - Árbol navegable por teclado con acciones según rol.
  - Barra reducida a iconos con nombre accesible en tablet.

  Tests: can.member-creates-structure-not-manages, a11y.axe-pages
  Revisión: Codex (…)
  Refs: F1-T11
  ```

### F1-T12 · Vista de tablero
- [ ] Hecha
- **Hito:** 2.
- **Hace:** columnas con cabecera, contador y "+ Tarea"; tarjeta según [DESIGN-SYSTEM §6](../DESIGN-SYSTEM.md#6-componentes) con huecos reservados y contador de subtareas; gestión de columnas para owner y admin.
- **Tests primero:** `xss.title-rendered-as-text`, `adv.unicode.titles` (render aislado).
- **Commit:**
  ```
  feat(web): 💄 vista de tablero con columnas, tarjetas y alta rápida

  - Tarjeta con clave, título, metadatos y huecos reservados (CLS < 0,1).
  - Títulos como texto y aislados en bidi.

  Tests: xss.title-rendered-as-text, adv.unicode.titles
  Revisión: Codex (…)
  Refs: F1-T12
  ```

### F1-T13 · Arrastrar y soltar
- [ ] Hecha
- **Hito:** 2.
- **Hace:** `pragmatic-drag-and-drop` con auto-scroll, indicador de destino y movimiento optimista con reversión y toast ([DESIGN-SYSTEM §7](../DESIGN-SYSTEM.md#7-arrastre-y-teclado)).
- **Tests primero:** `dnd.drop-from-foreign-source-ignored`, `dnd.drag-data-not-trusted` (E2E).
- **Commit:**
  ```
  feat(web): 🚸 arrastrar tarjetas entre columnas con movimiento optimista

  - Arrastre nativo con auto-scroll e indicador de destino.
  - Si el servidor rechaza, la tarjeta vuelve y se explica con un toast.

  Tests: dnd.drop-from-foreign-source-ignored, dnd.drag-data-not-trusted
  Revisión: Codex (…)
  Refs: F1-T13
  ```

### F1-T14 · Mover a y atajos de teclado
- [ ] Hecha
- **Hito:** 2.
- **Hace:** menú "Mover a" (botón `⋯`, `Shift+F10`, `M`), atajos con modificador y de una tecla desactivables en `/ajustes/atajos`, anuncios en la región `role="status"`.
- **Tests primero:** `a11y.shortcuts-ignored-in-inputs`, `a11y.axe-pages`.
- **Commit:**
  ```
  feat(web): ♿️ menú Mover a, atajos desactivables y anuncios accesibles

  - Mover a con columna y posición desde ratón, táctil y teclado.
  - Atajos de una tecla desactivables y nunca activos dentro de un input (WCAG 2.1.4).
  - Cada movimiento se anuncia en la región de estado.

  Tests: a11y.shortcuts-ignored-in-inputs, a11y.axe-pages
  Revisión: Codex (…)
  Refs: F1-T14
  ```

### F1-T15 · Tarea: panel y página
- [ ] Hecha
- **Hito:** 2.
- **Hace:** `/t/<clave>` como panel lateral en escritorio y página completa en móvil o por enlace ([FLUJO §9](../FLUJO.md#9-tarea)); edición de campos, fechas con hora opcional, descripción Markdown con vista previa sanitizada, subtareas, checklists, asignados y tags; cambio automático del workspace activo al abrir una tarea de otro.
- **Tests primero:** `xss.markdown-fixtures`, `can.resource-workspace-not-active` (E2E).
- **Commit:**
  ```
  feat(web): ✨ panel y página de tarea con Markdown sanitizado

  - /t/<clave> como panel en escritorio y página completa en móvil.
  - Descripción con react-markdown y rehype-sanitize.
  - Abrir una tarea de otro workspace con acceso cambia el activo.

  Tests: xss.markdown-fixtures, can.resource-workspace-not-active
  Revisión: Codex (…)
  Refs: F1-T15
  ```

### F1-T16 · Vista de lista
- [ ] Hecha
- **Hito:** 2.
- **Hace:** lista virtualizada con TanStack Table, filtros y orden en la URL con `nuqs`.
- **Tests primero:** `adv.url-filters-tampering`.
- **Commit:**
  ```
  feat(web): ✨ vista de lista con filtros y orden compartibles por URL

  - TanStack Table y Virtual para listas largas.
  - Parámetros de la URL validados; los inválidos se ignoran.

  Tests: adv.url-filters-tampering
  Revisión: Codex (…)
  Refs: F1-T16
  ```

### F1-T17 · Mis tareas
- [ ] Hecha
- **Hito:** 2.
- **Hace:** `/me` como inicio, con grupos plegables y estado vacío ([FLUJO §6](../FLUJO.md#6-mis-tareas)).
- **Tests primero:** `dates.today-uses-account-timezone` (E2E con dos zonas), `trash.hidden-everywhere` (web).
- **Commit:**
  ```
  feat(web): ✨ convertir Mis tareas en la pantalla de inicio

  - Vencidas, Hoy, Esta semana y Sin fecha según la zona de la cuenta.
  - Subtareas con el título del padre; grupos vacíos ocultos.

  Tests: dates.today-uses-account-timezone, trash.hidden-everywhere
  Revisión: Codex (…)
  Refs: F1-T17
  ```

### F1-T18 · Transferir y papelera en la web
- [ ] Hecha
- **Hito:** 2.
- **Hace:** diálogo de transferencia ([FLUJO §10](../FLUJO.md#10-transferir)) con destinos filtrados por permiso; enviar a la papelera con toast "Deshacer" y aviso en `/t/<clave>` de una tarea en la papelera.
- **Tests primero:** `escalation.guest-view-cannot-trash-or-transfer` (E2E: controles ocultos y llamada directa rechazada), `trash.hidden-everywhere`.
- **Commit:**
  ```
  feat(web): ✨ transferir tareas y enviarlas a la papelera con deshacer

  - Solo aparecen destinos donde el actor puede escribir.
  - Toast con Deshacer y aviso al abrir una tarea en la papelera.

  Tests: escalation.guest-view-cannot-trash-or-transfer, trash.hidden-everywhere
  Revisión: Codex (…)
  Refs: F1-T18
  ```

---

## Hito 3 · Tiempo real

### F1-T19 · Canales de proyecto, tablero y tarea
- [ ] Hecha
- **Hito:** 3.
- **Hace:** canales `project:`, `board:` y `task:` autorizados por `core`; `recheckSubscriptions` ante pérdida de acceso con `unsubscribed`; límites de canales, tamaño, frecuencia e inactividad ([TRD §8](../TRD.md#8-tiempo-real)).
- **Tests primero:** `ws.sub-unauthorized-channel-not-found`, `ws.sub-flood-limited-to-50`, `ws.message-over-64kb-closed`, `ws.binary-frame-closed`, `ws.unknown-message-type-closed`, `ws.idle-socket-closed-at-60s`, `realtime.revoke-closes-subscriptions`, `escalation.revoked-grant-mid-session`, `realtime.transfer-reaches-both-boards`.
- **Commit:**
  ```
  feat(worker): 🛂 canales de proyecto, tablero y tarea con recomprobación

  - Cada suscripción la autoriza core; perder el acceso envía unsubscribed.
  - Límites de 50 canales, 64 KB por mensaje y 60 s sin ping.

  Tests: ws.sub-unauthorized-channel-not-found, ws.sub-flood-limited-to-50,
    ws.message-over-64kb-closed, ws.binary-frame-closed, ws.unknown-message-type-closed,
    ws.idle-socket-closed-at-60s, realtime.revoke-closes-subscriptions,
    escalation.revoked-grant-mid-session, realtime.transfer-reaches-both-boards
  Revisión: Codex (…)
  Refs: F1-T19
  ```

### F1-T20 · Presencia
- [ ] Hecha
- **Hito:** 3.
- **Hace:** presencia por canal en el worker y avatares "+N" en tablero y tarea, con un solo anuncio agrupado ([DESIGN-SYSTEM §9](../DESIGN-SYSTEM.md#9-tiempo-real-en-la-interfaz)).
- **Tests primero:** `ws.presence-spoof-user-id-ignored`.
- **Commit:**
  ```
  feat(worker): ✨ presencia por canal con identidad tomada del socket

  - Mapa en memoria canal → personas; el userId nunca sale del mensaje.
  - Avatares con +N y anuncios agrupados en la web.

  Tests: ws.presence-spoof-user-id-ignored
  Revisión: Codex (…)
  Refs: F1-T20
  ```

### F1-T21 · Cliente de tiempo real: reconexión y reconciliación
- [ ] Hecha
- **Hito:** 3.
- **Hace:** hook de WebSocket con reconexión exponencial, `since` con el id del último evento recibido, ventana por `created_at` y deduplicación (TRD §8, D23), `resync` (con `WS_PUBLIC_URL` en local, comprobado con dos ventanas sobre compose), invalidación de TanStack Query, reconciliación de cambios optimistas, chip "Reconectando…" y animación de recolocación.
- **Tests primero:** `ws.since-with-foreign-event-id`, `ws.since-replay-abuse`, `ws.reconnect-out-of-order-commit`, `ws.event-payload-not-trusted-by-client`, `ws.reconnect-without-cursor-resyncs`, `realtime.workspace-deleted-replayed-on-reconnect`.
- **Commit:**
  ```
  feat(web): 🧵 tiempo real con reconexión, puesta al día y deduplicación

  - since con el id del último evento; los ids repetidos se descartan (D23).
  - resync recarga el canal; los eventos se validan con Zod antes de aplicarse.
  - Chip Reconectando… y recolocación animada de tarjetas.

  Tests: ws.since-with-foreign-event-id, ws.since-replay-abuse,
    ws.reconnect-out-of-order-commit, ws.event-payload-not-trusted-by-client,
    ws.reconnect-without-cursor-resyncs, realtime.workspace-deleted-replayed-on-reconnect
  Revisión: Codex (…)
  Refs: F1-T21
  ```

### F1-T22 · Medición del criterio 1
- [ ] Hecha
- **Hito:** 3.
- **Hace:** test de extremo a extremo con dos clientes reales y 100 operaciones que mide p95 de mutación a evento ([PRD §9](../PRD.md#9-criterios-de-éxito)).
- **Tests primero:** `ws.latency-p95-under-500ms`.
- **Commit:**
  ```
  test(worker): ✅ medir latencia p95 de mutación a evento

  - 100 operaciones con un cliente HTTP y otro WebSocket reales.
  - Falla si el p95 supera 500 ms (criterio 1).

  Tests: ws.latency-p95-under-500ms
  Revisión: Codex (…)
  Refs: F1-T22
  ```

---

## Hito 4 · Móvil, accesibilidad y cierre

### F1-T23 · Diseño móvil
- [ ] Hecha
- **Hito:** 4.
- **Hace:** a menos de 768 px, una columna por pantalla con `scroll-snap`, navegación inferior (Tablero, Lista, Yo), hojas inferiores y arrastre táctil; sin scroll horizontal de página ([DESIGN-SYSTEM §5](../DESIGN-SYSTEM.md#5-puntos-de-corte-y-estructura-de-la-app)).
- **Tests primero:** `mobile.touch-targets-min-size`, `a11y.axe-pages` (375, 412 y 768 px).
- **Commit:**
  ```
  feat(web): 📱 mostrar una columna por pantalla en móvil

  - scroll-snap con la siguiente columna asomando y puntos de paginación.
  - Navegación inferior con los destinos de F1 y safe-area respetada.
  - Objetivos táctiles al mínimo del sistema de diseño.

  Tests: mobile.touch-targets-min-size, a11y.axe-pages
  Revisión: Codex (…)
  Refs: F1-T23
  ```

### F1-T24 · Tema oscuro y movimiento reducido
- [ ] Hecha
- **Hito:** 4.
- **Hace:** tema oscuro completo y la regla única de `prefers-reduced-motion` ([DESIGN-SYSTEM §8](../DESIGN-SYSTEM.md#8-movimiento)).
- **Tests primero:** `a11y.contrast-tokens` (pares oscuros en pantalla), `a11y.axe-pages` (oscuro).
- **Commit:**
  ```
  feat(web): 💫 tema oscuro y respeto a prefers-reduced-motion

  - Todas las pantallas de F1 en claro y oscuro sin violaciones de axe.
  - Con movimiento reducido solo hay cambios de opacidad breves.

  Tests: a11y.contrast-tokens, a11y.axe-pages
  Revisión: Codex (…)
  Refs: F1-T24
  ```

### F1-T25 · Semilla con tareas, Lighthouse y criterio 5
- [ ] Hecha
- **Hito:** 4.
- **Hace:** semilla con proyectos y tareas de ejemplo, Lighthouse CI con accesibilidad ≥ 95, y lista de comprobación del criterio 5 del README probada con una persona externa.
- **Tests primero:** `seed.refuses-production` (con los datos nuevos).
- **Commit:**
  ```
  chore(db): 🌱 semilla con tareas de ejemplo y Lighthouse en CI

  - Proyectos, tableros y tareas de ejemplo para la demo local.
  - Lighthouse CI exige accesibilidad de 95 o más.

  Tests: seed.refuses-production
  Revisión: Codex (…)
  Refs: F1-T25
  ```

### F1-T26 · Cierre de la fase 1
- [ ] Hecha
- **Hito:** 4.
- **Hace:** todos los tests de F0 y F1 en verde; criterios 1, 4 y 5 verificados (incluida la prueba en un teléfono real); sesión de ataque manual con sus hallazgos como tests.
- **Tests primero:** los que salgan de la sesión manual.
- **Commit:**
  ```
  test(web): ✅ cerrar F1 con criterios 1, 4 y 5 y el ataque manual

  - Catálogo de F0 y F1 en verde y criterios del PRD verificados.
  - Prueba en teléfono real y en emulación de Pixel 7 e iPhone SE.
  - Hallazgos de la sesión manual cubiertos por tests.

  Tests: catálogo F0-F1 completo + nuevos de la sesión manual
  Revisión: Codex (…)
  Refs: F1-T26
  ```
