# Plan F4 · Profundidad

> Objetivo ([PRD §8](../PRD.md#8-fases-de-entrega)): campos personalizados, dependencias, automatizaciones, recurrencias, avisos de vencimiento, calendario y gantt, y los comandos y tools que faltan. Cierra el alcance completo. Ciclo de cada tarea: [README del plan](./README.md).

| Hito | Tareas | Rama |
|---|---|---|
| 1 · Campos y dependencias | T01–T04 | `fase-4/hito-1` |
| 2 · Automatizaciones | T05–T07 | `fase-4/hito-2` |
| 3 · Recurrencias y vencimientos | T08–T09 | `fase-4/hito-3` |
| 4 · Calendario, gantt, clientes y cierre | T10–T13 | `fase-4/hito-4` |

---

## Hito 1 · Campos y dependencias

### F4-T01 · Campos personalizados en el núcleo
- [ ] Hecha
- **Hito:** 1.
- **Hace:** `custom_field_defs` por proyecto (texto, número, fecha, casilla, lista) definidos por owner y admin, y `custom_field_values` validados según el tipo.
- **Tests primero:** `fields.type-tampering`.
- **Commit:**
  ```
  feat(core): 🦺 campos personalizados por proyecto con valores tipados

  - Texto, número, fecha, casilla y lista desplegable.
  - Valores validados contra su definición; definiciones ajenas no existen.

  Tests: fields.type-tampering
  Revisión: Codex (…)
  Refs: F4-T01
  ```

### F4-T02 · Campos personalizados en la web
- [ ] Hecha
- **Hito:** 1.
- **Hace:** gestión de definiciones en el proyecto, edición en la tarea y columnas en la vista de lista.
- **Tests primero:** `xss.title-rendered-as-text` (nombres y valores de campos), `a11y.axe-pages`.
- **Commit:**
  ```
  feat(web): ✨ definir y editar campos personalizados en tareas y lista

  - Definiciones por proyecto para owner y admin.
  - Cada campo aparece en la tarea y como columna de la lista.

  Tests: xss.title-rendered-as-text, a11y.axe-pages
  Revisión: Codex (…)
  Refs: F4-T02
  ```

### F4-T03 · Dependencias en el núcleo
- [ ] Hecha
- **Hito:** 1.
- **Hace:** `task_dependencies` con `blocks`, `relates_to` y `duplicates`, escritura exigida en ambas tareas, detección de ciclos en `blocks`, tareas en la papelera que no bloquean.
- **Tests primero:** `deps.cycle-detection-property`, `deps.cross-workspace`.
- **Commit:**
  ```
  feat(core): ✨ dependencias entre tareas con detección de ciclos

  - blocks, relates_to y duplicates; blocked_by es la lectura inversa.
  - Rechaza ciclos y dependencias con tareas de otro workspace.

  Tests: deps.cycle-detection-property, deps.cross-workspace
  Revisión: Codex (…)
  Refs: F4-T03
  ```

### F4-T04 · Dependencias en la web
- [ ] Hecha
- **Hito:** 1.
- **Hace:** sección de dependencias en la tarea con buscador por clave, candado en la tarjeta bloqueada y confirmación al moverla a `done` ([FLUJO §23](../FLUJO.md#23-recurrencias-campos-y-dependencias)).
- **Tests primero:** `deps.cross-workspace` (E2E), `a11y.axe-pages`.
- **Commit:**
  ```
  feat(web): ✨ dependencias en la tarea y candado en tarjetas bloqueadas

  - Buscador por clave para enlazar tareas.
  - Mover a done una tarea bloqueada pide confirmación.

  Tests: deps.cross-workspace, a11y.axe-pages
  Revisión: Codex (…)
  Refs: F4-T04
  ```

---

## Hito 2 · Automatizaciones

### F4-T05 · Modelo y evaluación de reglas
- [ ] Hecha
- **Hito:** 2.
- **Hace:** `automations` con vocabulario cerrado de disparadores, condiciones y acciones (sin purga), evaluación pura y plantillas escapadas; la regla actúa con los permisos actuales de quien la creó.
- **Tests primero:** `automations.action-outside-project`, `automations.cannot-purge`, `automations.template-injection`, `automations.property-never-exceeds-permissions`, `can.automation-uses-creator-permissions`.
- **Commit:**
  ```
  feat(core): 👔 reglas de automatización con vocabulario cerrado

  - Disparadores, condiciones y acciones validados; no existe la purga.
  - La regla actúa con los permisos actuales de quien la creó.

  Tests: automations.action-outside-project, automations.cannot-purge,
    automations.template-injection, automations.property-never-exceeds-permissions,
    can.automation-uses-creator-permissions
  Revisión: Codex (…)
  Refs: F4-T05
  ```

### F4-T06 · Ejecución de automatizaciones
- [ ] Hecha
- **Hito:** 2.
- **Hace:** ejecución en `event.process` con profundidad máxima 5, registro en `automation_runs` y pausa de la regla si su autor pierde permisos.
- **Tests primero:** `automations.loop-bomb`.
- **Commit:**
  ```
  feat(worker): ✨ ejecutar automatizaciones con límite de profundidad

  - Cadenas cortadas en la profundidad 5 y registradas.
  - Una regla cuyo autor pierde permisos se pausa y avisa.

  Tests: automations.loop-bomb
  Revisión: Codex (…)
  Refs: F4-T06
  ```

### F4-T07 · Constructor de automatizaciones
- [ ] Hecha
- **Hito:** 2.
- **Hace:** `/w/<slug>/automatizaciones` con el constructor "Cuando / Si / Hacer" y la lista de ejecuciones ([FLUJO §22](../FLUJO.md#22-automatizaciones)).
- **Tests primero:** `automations.crud-rejects-token-auth`, `a11y.axe-pages`.
- **Commit:**
  ```
  feat(web): ✨ constructor de automatizaciones y registro de ejecuciones

  - Cuando, Si y Hacer con opciones del vocabulario cerrado.
  - Solo owner y admin; nunca con token.

  Tests: automations.crud-rejects-token-auth, a11y.axe-pages
  Revisión: Codex (…)
  Refs: F4-T07
  ```

---

## Hito 3 · Recurrencias y vencimientos

### F4-T08 · Tareas recurrentes
- [ ] Hecha
- **Hito:** 3.
- **Hace:** `recurrences` con RRULE (`rrule-temporal`, comparado con `rrule`), límites contra reglas abusivas, job con `SKIP LOCKED` que crea cada instancia una sola vez y "Repetir" en la tarea.
- **Tests primero:** `recurrence.rejects-bombs`, `recurrence.dst-double-fire`, `recurrence.tick-creates-once`.
- **Commit:**
  ```
  feat(worker): ✨ crear tareas recurrentes con RRULE sin duplicados

  - Reglas abusivas rechazadas; cambio de horario sin duplicados.
  - Job con SKIP LOCKED: reintentos y dos workers crean una sola instancia.

  Tests: recurrence.rejects-bombs, recurrence.dst-double-fire, recurrence.tick-creates-once
  Revisión: Codex (…)
  Refs: F4-T08
  ```

### F4-T09 · Avisos de vencimiento y disparadores programados
- [ ] Hecha
- **Hito:** 3.
- **Hace:** job de vencimiento próximo en la zona de cada destinatario y disparadores cron de automatizaciones con `cron-parser`.
- **Tests primero:** `notifications.no-leak-to-guest` (avisos de vencimiento), `dates.today-uses-account-timezone` (destinatarios en distintas zonas).
- **Commit:**
  ```
  feat(worker): ✨ avisos de vencimiento próximo y disparadores programados

  - Cada destinatario recibe el aviso según su zona horaria.
  - Expresiones cron validadas con cron-parser.

  Tests: notifications.no-leak-to-guest, dates.today-uses-account-timezone
  Revisión: Codex (…)
  Refs: F4-T09
  ```

---

## Hito 4 · Calendario, gantt, clientes y cierre

### F4-T10 · Calendario
- [ ] Hecha
- **Hito:** 4.
- **Hace:** vista de calendario con FullCalendar (mes y semana, agenda en móvil) y arrastre que cambia la fecha.
- **Tests primero:** `calendar.drag-without-permission`, `a11y.axe-pages`.
- **Commit:**
  ```
  feat(web): ✨ vista de calendario con arrastre para cambiar fechas

  - Mes y semana en escritorio; agenda en móvil.
  - Sin permiso de escritura, la tarea vuelve a su sitio.

  Tests: calendar.drag-without-permission, a11y.axe-pages
  Revisión: Codex (…)
  Refs: F4-T10
  ```

### F4-T11 · Gantt
- [ ] Hecha
- **Hito:** 4.
- **Hace:** gantt en SVG propio con barras de inicio a vencimiento, flechas de dependencias y arrastre que mueve o estira; lista con fechas en móvil.
- **Tests primero:** `deps.cycle-detection-property` (al arrastrar), `calendar.drag-without-permission` (gantt).
- **Commit:**
  ```
  feat(web): ✨ gantt con dependencias y arrastre de fechas

  - SVG propio virtualizado con flechas de dependencia.
  - Arrastrar mueve o estira; los ciclos se rechazan.

  Tests: deps.cycle-detection-property, calendar.drag-without-permission
  Revisión: Codex (…)
  Refs: F4-T11
  ```

### F4-T12 · Búsqueda, notificaciones, campos y dependencias en CLI y MCP
- [ ] Hecha
- **Hito:** 4.
- **Hace:** `foco search`, `notification list|read`, `task field`, `task link|unlink`, y las tools de F4 hasta las 34 de [TRD §10](../TRD.md#10-cli-y-mcp).
- **Tests primero:** `mcp.tools-scope-table` (34 tools), `search.no-leak-property` (CLI y MCP), `notifications.markRead-foreign-returns-not-found` (MCP).
- **Commit:**
  ```
  feat(cli): ✨ buscar, notificar, campos y dependencias en CLI y MCP

  - Comandos search, notification, task field y task link.
  - Tools de F4: 34 en total, idénticas a la tabla del TRD.

  Tests: mcp.tools-scope-table, search.no-leak-property,
    notifications.markRead-foreign-returns-not-found
  Revisión: Codex (…)
  Refs: F4-T12
  ```

### F4-T13 · Cierre de la fase 4
- [ ] Hecha
- **Hito:** 4.
- **Hace:** catálogo completo en verde, sesión de ataque manual centrada en automatizaciones y recurrencias, y decisión sobre F5 registrada en el PRD.
- **Tests primero:** los que salgan de la sesión manual.
- **Commit:**
  ```
  test(core): ✅ cerrar F4 con el catálogo completo y el ataque manual

  - Catálogo adversarial completo en verde.
  - Hallazgos con automatizaciones y recurrencias cubiertos por tests.

  Tests: catálogo completo + nuevos de la sesión manual
  Revisión: Codex (…)
  Refs: F4-T13
  ```
