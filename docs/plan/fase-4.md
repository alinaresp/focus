---
scope: fase-4
tipo: plan-de-implementacion
prd: docs/PRD.md
---

# Plan F4 — Profundidad

**Fase:** F4 · **Hitos:** 4 · **Estado:** no empezado · **Última actualización:** 2026-12-21

**Fuente normativa:** [PRD](../PRD.md) [§4](../PRD.md#4-fases-de-entrega) (fila F4), [§7](../PRD.md#7-proyectos-carpetas-y-tableros) (punto 7, calendario y gantt), [§8.1](../PRD.md#81-contenido) (puntos 8 y 9, campos y dependencias), [§11](../PRD.md#11-notificaciones) (vencimientos), [§13](../PRD.md#13-automatizaciones), [§14](../PRD.md#14-cli-y-mcp), [§16](../PRD.md#16-clientes-y-paridad), [§22](../PRD.md#22-checklist-de-salida) y [§23](../PRD.md#23-decisiones-de-producto).

**Documentos vinculantes:** [AGENTS](../../AGENTS.md) · [TRD](../TRD.md) [§4](../TRD.md#4-stack-y-versiones), [§5](../TRD.md#5-modelo-de-datos), [§6](../TRD.md#6-permisos), [§7](../TRD.md#7-eventos-de-dominio), [§10](../TRD.md#10-cli-y-mcp), [§15](../TRD.md#15-decisiones) y [§16](../TRD.md#16-hipótesis-por-verificar) · [ESTANDARES](../ESTANDARES.md) · [FLUJO](../FLUJO.md) [§22](../FLUJO.md#22-automatizaciones), [§23](../FLUJO.md#23-recurrencias-campos-y-dependencias) y [§24](../FLUJO.md#24-calendario-y-gantt) · [DESIGN-SYSTEM](../DESIGN-SYSTEM.md) · [TESTING-ADVERSARIAL](../TESTING-ADVERSARIAL.md) [§4.6](../TESTING-ADVERSARIAL.md#46-tokens-cli-y-mcp), [§4.10](../TESTING-ADVERSARIAL.md#410-búsqueda-y-notificaciones), [§4.11](../TESTING-ADVERSARIAL.md#411-papelera-automatizaciones-y-recurrencias), [§4.13](../TESTING-ADVERSARIAL.md#413-repositorio-entorno-e-interfaz) y [§5](../TESTING-ADVERSARIAL.md#5-criterio-de-salida-por-fase)

> Plan de ejecución, no fuente normativa. Si contradice el PRD, gana el PRD; en lo técnico, el TRD. Ciclo de cada tarea y reglas: [README del plan](./README.md).

---

## §0. Cómo se usa

- Objetivo ([PRD §4](../PRD.md#4-fases-de-entrega)): campos personalizados, dependencias, automatizaciones, recurrencias, avisos de vencimiento, calendario y gantt, y los comandos y tools que faltan. Cierra el alcance completo.
- Las tareas van en orden, de F4-T01 a F4-T13. F4 no empieza hasta que F3 está cerrada (su casilla en [PRD §22](../PRD.md#22-checklist-de-salida) marcada y `develop` fusionada a `main`).
- Cada hito se trabaja en `fase-4/hito-M`, creada desde `develop`; al cerrarlo se fusiona a `develop` y la rama se borra ([README del plan](./README.md#cierre-de-un-hito-y-de-una-fase)).
- El campo «Commit» de cada tarea es la cabecera propuesta; el cuerpo y los pies se escriben al commitear, con lo que de verdad se hizo.
- Si algo no puede hacerse como dicen el PRD, el TRD o este plan, se anota en §9 **antes** de hacerlo distinto; si toca una regla de producto, se pregunta al autor.
- Al cerrar F4 (F4-T13) se decide F5 y se registra en el PRD: F5 no tiene plan hasta entonces.

## §1. Prerrequisitos

- [ ] F3 cerrada: su casilla en [PRD §22](../PRD.md#22-checklist-de-salida) marcada y `develop` fusionada a `main`.
- [ ] Todos los tests del catálogo con fase F0–F3 en verde sobre `develop`.
- [ ] Búsqueda y notificaciones de F3 funcionando en la web: F4-T09 y F4-T12 las extienden.
- [ ] Filas de [TRD §4](../TRD.md#4-stack-y-versiones) para recurrencias (`rrule-temporal`, `rrule`), cron (`cron-parser`) y calendario (FullCalendar React) presentes; Context7 consultado antes de usar su API.
- [ ] Contenedor `dev` operativo y Codex con sesión en el equipo del autor.

## §2. Decisiones ya cerradas que el plan aplica

| Decisión | Referencia |
|---|---|
| Vencimiento como fecha con hora opcional, sin zona; "hoy" y los avisos de vencimiento se calculan en el servidor con la zona de cada cuenta (F4-T09, F4-T10, F4-T11). | [DP-03](../PRD.md#23-decisiones-de-producto), [D25](../TRD.md#15-decisiones) |
| Email activado por defecto solo para menciones y asignaciones; el de vencimiento se activa por tipo (F4-T09). | [DP-08](../PRD.md#23-decisiones-de-producto) |
| Clave pública por workspace: dependencias y comandos enlazan tareas por clave (F4-T04, F4-T12). | [DP-09](../PRD.md#23-decisiones-de-producto), [D11](../TRD.md#15-decisiones) |
| La administración, incluidas las automatizaciones, solo desde la web: ninguna tool ni comando las gestiona (F4-T07, F4-T12). | [DP-16](../PRD.md#23-decisiones-de-producto) |
| Solo Postgres: cola y cron con pg-boss para automatizaciones, recurrencias y avisos (F4-T06, F4-T08, F4-T09). | [D1](../TRD.md#15-decisiones) |
| Outbox y `event.process` en pg-boss: las automatizaciones se evalúan al consumir el evento (F4-T06). | [D8](../TRD.md#15-decisiones) |
| Tokens de cuenta con scopes: cada tool y comando nuevo exige el suyo (F4-T12). | [D10](../TRD.md#15-decisiones) |
| Papelera con `deleted_at`: una tarea en la papelera no bloquea (F4-T03). | [D12](../TRD.md#15-decisiones) |
| `Temporal` nativo para fechas y recurrencias (F4-T08). | [D15](../TRD.md#15-decisiones) |
| Nombres de tools MCP sin prefijo (F4-T12). | [D28](../TRD.md#15-decisiones) |
| Tests de integración del worker contra el Postgres de compose, una base por archivo (F4-T06, F4-T08, F4-T09). | [D29](../TRD.md#15-decisiones) |

## §3. Hitos

| Hito | Tareas | Rama |
|---|---|---|
| 1 · Campos y dependencias | T01–T04 | `fase-4/hito-1` |
| 2 · Automatizaciones | T05–T07 | `fase-4/hito-2` |
| 3 · Recurrencias y vencimientos | T08–T09 | `fase-4/hito-3` |
| 4 · Calendario, gantt, clientes y cierre | T10–T13 | `fase-4/hito-4` |

### Hito 1 · Campos y dependencias

**Objetivo:** campos personalizados tipados por proyecto y dependencias entre tareas, en el núcleo y en la web.

#### F4-T01 · Campos personalizados en el núcleo
- [ ] Hecha
- **Hace:** `custom_field_defs` por proyecto (texto, número, fecha, casilla, lista) definidos por owner y admin, y `custom_field_values` validados según el tipo; una definición de otro proyecto no existe.
- **Tests primero:** `fields.type-tampering`.
- **Commit:** `feat(core): 🦺 campos personalizados por proyecto con valores tipados`

#### F4-T02 · Campos personalizados en la web
- [ ] Hecha
- **Hace:** gestión de definiciones en el proyecto, edición en la tarea y columnas en la vista de lista. Las definiciones las gestionan owner y admin.
- **Tests primero:** `xss.title-rendered-as-text` (nombres y valores de campos), `a11y.axe-pages`.
- **Commit:** `feat(web): ✨ definir y editar campos personalizados en tareas y lista`

#### F4-T03 · Dependencias en el núcleo
- [ ] Hecha
- **Hace:** `task_dependencies` con `blocks`, `relates_to` y `duplicates`, escritura exigida en ambas tareas, detección de ciclos en `blocks`, tareas en la papelera que no bloquean. `blocked_by` es la lectura inversa de `blocks`; una dependencia con una tarea de otro workspace no existe.
- **Tests primero:** `deps.cycle-detection-property`, `deps.cross-workspace`.
- **Commit:** `feat(core): ✨ dependencias entre tareas con detección de ciclos`

#### F4-T04 · Dependencias en la web
- [ ] Hecha
- **Hace:** sección de dependencias en la tarea con buscador por clave, candado en la tarjeta bloqueada y confirmación al moverla a `done` ([FLUJO §23](../FLUJO.md#23-recurrencias-campos-y-dependencias)).
- **Tests primero:** `deps.cross-workspace` (E2E), `a11y.axe-pages`.
- **Commit:** `feat(web): ✨ dependencias en la tarea y candado en tarjetas bloqueadas`

**Listo cuando:** desde la web, owner o admin define un campo de cada tipo, se edita en una tarea y aparece como columna de la lista; se crea una dependencia `blocks` por clave y la tarjeta bloqueada muestra el candado y pide confirmación al moverla a `done`; `fields.type-tampering`, `deps.cycle-detection-property`, `deps.cross-workspace`, `xss.title-rendered-as-text` y `a11y.axe-pages` en verde.

### Hito 2 · Automatizaciones

**Objetivo:** reglas "cuando / si / hacer" con vocabulario cerrado que se ejecutan en el worker sin exceder los permisos de quien las creó.

#### F4-T05 · Modelo y evaluación de reglas
- [ ] Hecha
- **Hace:** `automations` con vocabulario cerrado de disparadores, condiciones y acciones (sin purga), evaluación pura y plantillas escapadas; la regla actúa con los permisos actuales de quien la creó.
- **Tests primero:** `automations.action-outside-project`, `automations.cannot-purge`, `automations.template-injection`, `automations.property-never-exceeds-permissions`, `can.automation-uses-creator-permissions`.
- **Commit:** `feat(core): 👔 reglas de automatización con vocabulario cerrado`

#### F4-T06 · Ejecución de automatizaciones
- [ ] Hecha
- **Hace:** ejecución en `event.process` con profundidad máxima 5, registro en `automation_runs` y pausa de la regla si su autor pierde permisos. Las cadenas cortadas quedan registradas y la pausa se avisa.
- **Tests primero:** `automations.loop-bomb`.
- **Commit:** `feat(worker): ✨ ejecutar automatizaciones con límite de profundidad`

#### F4-T07 · Constructor de automatizaciones
- [ ] Hecha
- **Hace:** `/w/<slug>/automatizaciones` con el constructor "Cuando / Si / Hacer" y la lista de ejecuciones ([FLUJO §22](../FLUJO.md#22-automatizaciones)). Solo para owner y admin, nunca con token.
- **Tests primero:** `automations.crud-rejects-token-auth`, `a11y.axe-pages`.
- **Commit:** `feat(web): ✨ constructor de automatizaciones y registro de ejecuciones`

**Listo cuando:** una regla creada en el constructor por owner o admin se ejecuta al darse su disparador y aparece en la lista de ejecuciones; dos reglas que se disparan mutuamente se cortan en la profundidad 5; los seis tests `automations.*` y `can.automation-uses-creator-permissions` en verde.

### Hito 3 · Recurrencias y vencimientos

**Objetivo:** tareas recurrentes sin duplicados, avisos de vencimiento próximo en la zona de cada destinatario y disparadores programados.

#### F4-T08 · Tareas recurrentes
- [ ] Hecha
- **Hace:** `recurrences` con RRULE (`rrule-temporal`, comparado con `rrule`), límites contra reglas abusivas, job con `SKIP LOCKED` que crea cada instancia una sola vez y "Repetir" en la tarea. Una sola instancia también con reintentos, dos workers o un cambio de horario.
- **Tests primero:** `recurrence.rejects-bombs`, `recurrence.dst-double-fire`, `recurrence.tick-creates-once`.
- **Commit:** `feat(worker): ✨ crear tareas recurrentes con RRULE sin duplicados`

#### F4-T09 · Avisos de vencimiento y disparadores programados
- [ ] Hecha
- **Hace:** job de vencimiento próximo en la zona de cada destinatario y disparadores cron de automatizaciones con `cron-parser`, que valida las expresiones.
- **Tests primero:** `notifications.no-leak-to-guest` (avisos de vencimiento), `dates.today-uses-account-timezone` (destinatarios en distintas zonas).
- **Commit:** `feat(worker): ✨ avisos de vencimiento próximo y disparadores programados`

**Listo cuando:** una tarea con "Repetir" genera una sola instancia por ocurrencia aunque haya reintentos, dos workers o cambio de horario; dos destinatarios en zonas distintas reciben el aviso de vencimiento próximo cada uno a su hora y un guest sin acceso no lo recibe; una regla con disparador cron se ejecuta; `recurrence.*`, `notifications.no-leak-to-guest` y `dates.today-uses-account-timezone` en verde.

### Hito 4 · Calendario, gantt, clientes y cierre

**Objetivo:** vistas de calendario y gantt, los comandos y tools que faltan hasta las 34 del TRD, y el cierre del alcance completo.

#### F4-T10 · Calendario
- [ ] Hecha
- **Hace:** vista de calendario con FullCalendar (mes y semana, agenda en móvil) y arrastre que cambia la fecha. Sin permiso de escritura, la tarea vuelve a su sitio.
- **Tests primero:** `calendar.drag-without-permission`, `a11y.axe-pages`.
- **Commit:** `feat(web): ✨ vista de calendario con arrastre para cambiar fechas`

#### F4-T11 · Gantt
- [ ] Hecha
- **Hace:** gantt en SVG propio con barras de inicio a vencimiento, flechas de dependencias y arrastre que mueve o estira; lista con fechas en móvil. El SVG va virtualizado y un arrastre que crearía un ciclo se rechaza.
- **Tests primero:** `deps.cycle-detection-property` (al arrastrar), `calendar.drag-without-permission` (gantt).
- **Commit:** `feat(web): ✨ gantt con dependencias y arrastre de fechas`

#### F4-T12 · Búsqueda, notificaciones, campos y dependencias en CLI y MCP
- [ ] Hecha
- **Hace:** `foco search`, `notification list|read`, `task field`, `task link|unlink`, y las tools de F4 hasta las 34 de [TRD §10](../TRD.md#10-cli-y-mcp), idénticas a su tabla.
- **Tests primero:** `mcp.tools-scope-table` (34 tools), `search.no-leak-property` (CLI y MCP), `notifications.markRead-foreign-returns-not-found` (MCP).
- **Commit:** `feat(cli): ✨ buscar, notificar, campos y dependencias en CLI y MCP`

#### F4-T13 · Cierre de la fase 4
- [ ] Hecha
- **Hace:** catálogo completo en verde, sesión de ataque manual centrada en automatizaciones y recurrencias, y decisión sobre F5 registrada en el PRD. Los hallazgos de la sesión entran al catálogo como tests.
- **Tests primero:** los que salgan de la sesión manual.
- **Commit:** `test(core): ✅ cerrar F4 con el catálogo completo y el ataque manual`

**Listo cuando:** calendario y gantt cambian fechas por arrastre y devuelven la tarjeta a su sitio sin permiso; el servidor MCP expone exactamente las 34 tools de TRD §10 y el CLI los comandos de F4; la checklist de §5 está completa.

## §4. Hallazgos conocidos

Ninguna hipótesis del [TRD §16](../TRD.md#16-hipótesis-por-verificar) se verifica en F4.

| # | Hallazgo | Cómo se verifica | Tarea |
|---|---|---|---|
| 1 | La librería de recurrencias no está fijada: [TRD §4](../TRD.md#4-stack-y-versiones) elige `rrule-temporal` con `rrule` como salida y dice «se fija en F4 con pruebas de cambio de horario». | `recurrence.dst-double-fire` con ambas librerías; si se cambia la elección, se actualiza la fila del TRD §4. | F4-T08 |
| 2 | `trash.hidden-everywhere` crece con cada cliente ([TESTING-ADVERSARIAL §5](../TESTING-ADVERSARIAL.md#5-criterio-de-salida-por-fase)) e incluye el calendario, pero ninguna tarea de F4 lo lista. | Extender el test al calendario, el gantt, `foco search` y las tools nuevas. | F4-T10, F4-T11, F4-T12 (lo comprueba F4-T13) |
| 3 | El email de vencimiento próximo se activa por tipo ([PRD §11](../PRD.md#11-notificaciones), DP-08); F4-T09 no lo nombra. | Test de comportamiento: sin el tipo activado solo hay aviso in-app; activado, llega también el email. | F4-T09 |

## §5. Checklist de salida

- [ ] Alcance completo de [PRD §4](../PRD.md#4-fases-de-entrega) entregado: campos, dependencias, automatizaciones, recurrencias, calendario y gantt, avisos de vencimiento, y comandos y tools de búsqueda, notificaciones, campos y dependencias.
- [ ] Todos los tests del catálogo con fase F0 a F4 en verde, incluidos los que crecen con cada cliente ([TESTING-ADVERSARIAL §5](../TESTING-ADVERSARIAL.md#5-criterio-de-salida-por-fase)).
- [ ] Hallazgos de §4 resueltos.
- [ ] Revisión de seguridad de §6 marcada.
- [ ] Sesión de ataque manual hecha y sus hallazgos en el catálogo como tests.
- [ ] Documentación sincronizada con el código (PRD, TRD, FLUJO, README).
- [ ] Casilla F4 de [PRD §22](../PRD.md#22-checklist-de-salida) marcada en el commit de cierre; después, `develop` se fusiona a `main` ([cierre](./README.md#cierre-de-un-hito-y-de-una-fase)).

## §6. Revisión de seguridad (control → test)

| Control | Norma | Test |
|---|---|---|
| Una automatización actúa con los permisos actuales de quien la creó y nunca los excede; si los pierde, falla y se pausa. | [TRD §6](../TRD.md#6-permisos) | `can.automation-uses-creator-permissions`, `automations.property-never-exceeds-permissions` |
| Las acciones de una regla no salen de su proyecto ni de su workspace. | [PRD §13](../PRD.md#13-automatizaciones), [TRD §6](../TRD.md#6-permisos) | `automations.action-outside-project` |
| El vocabulario de acciones no incluye la purga. | [PRD §13](../PRD.md#13-automatizaciones) | `automations.cannot-purge` |
| Las reglas solo se gestionan desde la web por owner y admin; nunca con token. | [PRD §16](../PRD.md#16-clientes-y-paridad), [TRD §6](../TRD.md#6-permisos) | `automations.crud-rejects-token-auth` |
| Las cadenas de automatizaciones se cortan en la profundidad 5. | [TRD §7](../TRD.md#7-eventos-de-dominio) | `automations.loop-bomb` |
| Las plantillas de comentario de una regla se escapan. | [PRD §13](../PRD.md#13-automatizaciones), [PRD §21](../PRD.md#21-testing-adversarial) | `automations.template-injection` |
| Las recurrencias rechazan reglas abusivas y crean cada instancia una sola vez. | [PRD §13](../PRD.md#13-automatizaciones), [TRD §7](../TRD.md#7-eventos-de-dominio) | `recurrence.rejects-bombs`, `recurrence.dst-double-fire`, `recurrence.tick-creates-once` |
| Los valores de campos personalizados se validan contra su tipo; una definición ajena no existe; nombres y valores se muestran como texto. | [PRD §8.1](../PRD.md#81-contenido), [TRD §5](../TRD.md#5-modelo-de-datos) | `fields.type-tampering`, `xss.title-rendered-as-text` |
| Las dependencias no forman ciclos ni cruzan workspaces. | [PRD §8.1](../PRD.md#81-contenido), [TRD §5](../TRD.md#5-modelo-de-datos) | `deps.cycle-detection-property`, `deps.cross-workspace` |
| Arrastrar en calendario o gantt sin permiso de escritura no cambia nada. | [PRD §7](../PRD.md#7-proyectos-carpetas-y-tableros), [TRD §6](../TRD.md#6-permisos) | `calendar.drag-without-permission` |
| Los avisos de vencimiento no revelan nada a quien ya no puede verlo. | [PRD §11](../PRD.md#11-notificaciones) | `notifications.no-leak-to-guest`, `notifications.access-rechecked-on-send` |
| Cada tool y comando nuevo exige su scope; ninguno administra ni purga. | [PRD §14](../PRD.md#14-cli-y-mcp), [TRD §10](../TRD.md#10-cli-y-mcp) | `mcp.tools-scope-table`, `mcp.scope.read-token-write-tools-error`, `adv.token.read-scope-writes-cli`, `adv.token.admin-via-token` |
| Búsqueda y notificaciones por CLI y MCP no filtran recursos ni avisos ajenos. | [PRD §12](../PRD.md#12-búsqueda), [PRD §11](../PRD.md#11-notificaciones) | `search.no-leak-property`, `notifications.markRead-foreign-returns-not-found` |
| El contenido de usuario que devuelven las tools nuevas llega delimitado como datos. | [PRD §14](../PRD.md#14-cli-y-mcp), [TRD §10](../TRD.md#10-cli-y-mcp) | `adv.mcp.injection-roundtrip` |

Se marca verificada en la tarea de cierre (F4-T13).

## §9. Desvíos

| ID | Fecha | Documento y sección | Qué dice | Qué se hace | Por qué | Documento a corregir |
|---|---|---|---|---|---|---|
| — | — | — | Sin desvíos todavía. | — | — | — |

Los desvíos de esta fase se numeran `DV-F4-01`, `DV-F4-02`…
