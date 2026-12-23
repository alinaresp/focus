---
scope: fase-3
tipo: plan-de-implementacion
prd: docs/PRD.md
---

# Plan F3 — Colaboración

**Fase:** F3 · **Hitos:** 4 · **Estado:** no empezado · **Última actualización:** 2026-12-21

**Fuente normativa:** [PRD](../PRD.md) [§2.3 (H4)](../PRD.md#23-historias-de-usuario), [§4](../PRD.md#4-fases-de-entrega), [§5](../PRD.md#5-modelo-de-acceso), [§6.4](../PRD.md#64-compartir-con-invitados), [§7](../PRD.md#7-proyectos-carpetas-y-tableros) (Mis tareas), [§8.1](../PRD.md#81-contenido), [§8.3](../PRD.md#83-papelera), [§9](../PRD.md#9-tiempo-real), [§11](../PRD.md#11-notificaciones), [§12](../PRD.md#12-búsqueda), [§14](../PRD.md#14-cli-y-mcp), [§15](../PRD.md#15-bitácora), [§22](../PRD.md#22-checklist-de-salida), [§23](../PRD.md#23-decisiones-de-producto).

**Documentos vinculantes:** [AGENTS](../../AGENTS.md) · [TRD](../TRD.md) [§5](../TRD.md#5-modelo-de-datos), [§6](../TRD.md#6-permisos), [§7](../TRD.md#7-eventos-de-dominio), [§8](../TRD.md#8-tiempo-real), [§10](../TRD.md#10-cli-y-mcp), [§12](../TRD.md#12-adjuntos-f3), [§15](../TRD.md#15-decisiones) · [ESTANDARES](../ESTANDARES.md) · [FLUJO](../FLUJO.md) [§11](../FLUJO.md#11-papelera), [§16](../FLUJO.md#16-compartido-conmigo)–[§21](../FLUJO.md#21-bitácora) · [DESIGN-SYSTEM](../DESIGN-SYSTEM.md) · [TESTING-ADVERSARIAL](../TESTING-ADVERSARIAL.md) [§4.2](../TESTING-ADVERSARIAL.md#42-permisos-can-y-escalada), [§4.5](../TESTING-ADVERSARIAL.md#45-contenido-hostil), [§4.6](../TESTING-ADVERSARIAL.md#46-tokens-cli-y-mcp), [§4.9](../TESTING-ADVERSARIAL.md#49-adjuntos), [§4.10](../TESTING-ADVERSARIAL.md#410-búsqueda-y-notificaciones), [§4.11](../TESTING-ADVERSARIAL.md#411-papelera-automatizaciones-y-recurrencias), [§5](../TESTING-ADVERSARIAL.md#5-criterio-de-salida-por-fase).

> Plan de ejecución, no fuente normativa. Si contradice el PRD, gana el PRD; en lo técnico, el TRD. Ciclo de cada tarea y reglas: [README del plan](./README.md).

## §0. Cómo se usa

- Las tareas van en orden, de F3-T01 a F3-T17; F3-T14 depende además de F1-T18b, que construye la vista de papelera mínima.
- F3 no empieza hasta que F2 esté cerrada: su tarea de cierre hecha y su casilla marcada en [PRD §22](../PRD.md#22-checklist-de-salida).
- Cada hito se trabaja en `fase-3/hito-M`, creada desde `develop`; al cumplir su «Listo cuando» se fusiona a `develop` y la rama se borra.
- El campo «Commit» de cada tarea es la cabecera propuesta; el cuerpo y los pies se escriben al commitear, con lo que de verdad se hizo ([ESTANDARES §9](../ESTANDARES.md#9-commits-ramas-y-pull-requests)).
- Todo lo que se haga distinto de lo escrito se anota en §9 **antes** de hacerlo; si toca una regla de producto (quién comparte, quién recibe avisos, quién purga), se pregunta al autor.

## §1. Prerrequisitos

- [ ] F2 cerrada: F2-T19 hecha, `develop` fusionada a `main` y casilla F2 marcada en [PRD §22](../PRD.md#22-checklist-de-salida).
- [ ] F1-T18b hecha: la vista `/w/<slug>/papelera` existe con lista y «Restaurar» ([DP-18](../PRD.md#23-decisiones-de-producto)).
- [ ] Grants, su verificación en `can()` y la invitación con grant en el núcleo funcionando desde F0 ([PRD §6.4](../PRD.md#64-compartir-con-invitados)).
- [ ] `trash.hidden-everywhere`, `mcp.tools-scope-table` y `a11y.axe-pages` en verde al cierre de F2; en F3 crecen con las superficies nuevas.
- [ ] Rama `fase-3/hito-1` creada desde `develop` actualizado.
- [ ] Codex disponible y con sesión en el equipo del autor.

## §2. Decisiones ya cerradas que el plan aplica

| Decisión | Referencia |
|---|---|
| Un member ve nombre, handle y avatar de los demás, no su email, rol ni invitaciones; base de la lista de mencionables. | [DP-06](../PRD.md#23-decisiones-de-producto) |
| Menciones por `@handle`, campo propio y único de la cuenta. | [DP-07](../PRD.md#23-decisiones-de-producto) |
| Email de notificaciones activado por defecto para menciones y asignaciones; el resto, por tipo. | [DP-08](../PRD.md#23-decisiones-de-producto) |
| Los grants de un guest se suman: basta que uno autorice la acción. | [DP-12](../PRD.md#23-decisiones-de-producto) |
| «Compartido conmigo» existe en F0 en versión mínima; F3 lo completa. | [DP-14](../PRD.md#23-decisiones-de-producto) |
| La administración (accesos, purga) solo desde la web; ningún token ni tool purga. | [DP-16](../PRD.md#23-decisiones-de-producto) |
| Vista de papelera mínima en F1; purga y «Eliminar para siempre» en F3. | [DP-18](../PRD.md#23-decisiones-de-producto) |
| Solo Postgres, también para la búsqueda de texto completo. | [D1](../TRD.md#15-decisiones) |
| Outbox con `events`, `event_outbox` y pg-boss: las notificaciones salen de eventos confirmados (`event.process`). | [D8](../TRD.md#15-decisiones) |
| Membresía con un rol más grants solo para guests. | [D9](../TRD.md#15-decisiones) |
| Papelera con `deleted_at` y `events.task_id` sin FK: la bitácora sobrevive a la purga. | [D12](../TRD.md#15-decisiones) |
| Nombres de tools MCP sin prefijo (`list_comments`, `add_comment`). | [D28](../TRD.md#15-decisiones) |

## §3. Hitos

| Hito | Tareas | Rama |
|---|---|---|
| 1 · Compartir con guests | T01–T02 | `fase-3/hito-1` |
| 2 · Comentarios y adjuntos | T03–T07 | `fase-3/hito-2` |
| 3 · Notificaciones | T08–T10 | `fase-3/hito-3` |
| 4 · Búsqueda, bitácora, papelera y cierre | T11–T17 | `fase-3/hito-4` |

### Hito 1 · Compartir con guests

**Objetivo:** compartir proyectos y tareas con guests desde la interfaz y que el guest vea solo lo suyo, en todos sus workspaces.

#### F3-T01 · Compartir y revocar desde un recurso
- [ ] Hecha
- **Hace:** "Compartir" en proyecto y tarea con email y nivel; según la membresía existente, crea el grant, invita con grant o informa "Ya tiene acceso" ([FLUJO §17](../FLUJO.md#17-compartir-un-proyecto-o-una-tarea)); lista de accesos y revocación con `unsubscribed`. A owner, admin o member se les informa sin crear nada.
- **Tests primero:** `auth.grant-json-tampering` (desde la interfaz), `escalation.revoked-grant-mid-session` (E2E), `can.grant-on-foreign-workspace-resource-ignored`.
- **Commit:** `feat(web): 🛂 compartir proyectos y tareas con guests y revocar accesos`

#### F3-T02 · Compartido conmigo y experiencia del guest
- [ ] Hecha
- **Hace:** `/compartido` con recursos de todos los workspaces, navegación de guest (Compartido, Buscar, Avisos), controles ocultos según nivel y aterrizaje correcto tras entrar ([FLUJO §16](../FLUJO.md#16-compartido-conmigo)). Los controles se ocultan, no se deshabilitan. Avisos sin contenido para lo que hoy un guest no oye en vivo (visto en F1-T21): que le amplíen un grant, y los cambios de tags; con un grant solo de la tarea, los de su columna.
- **Tests primero:** `escalation.guest-task-grant-cannot-list-board` (E2E), `escalation.guest-comment-grant-cannot-edit-title` (E2E), `a11y.axe-pages`.
- **Commit:** `feat(web): ✨ añadir Compartido conmigo y navegación de guests`

**Listo cuando:** un owner comparte un proyecto con un email sin cuenta y una tarea con un guest existente; el guest ve ambos en `/compartido` y nada más, sin controles por encima de su nivel; al revocar un grant con el recurso abierto, la siguiente lectura falla y llega `unsubscribed`; los tests de F3-T01 y F3-T02 en verde.

### Hito 2 · Comentarios y adjuntos

**Objetivo:** comentar con menciones, hilos y adjuntos en la web, el CLI y el MCP, y observar tareas.

#### F3-T03 · Comentarios, hilos, menciones y observadores en el núcleo
- [ ] Hecha
- **Hace:** tablas `comments`, `mentions`, `task_watchers`; crear, editar y borrar propios, moderar (owner y admin), responder en hilo; menciones por `@handle` solo de personas con acceso; observar y dejar de observar. Una mención a quien no tiene acceso queda como texto; para un guest, las personas asignables y mencionables se limitan a las del recurso.
- **Tests primero:** `notifications.mention-without-access-ignored`, `xss.markdown-fixtures` (comentarios), `can.guest-people-list-limited`.
- **Commit:** `feat(core): ✨ comentarios con hilos, menciones por handle y observadores`

#### F3-T04 · Comentarios en la web
- [ ] Hecha
- **Hace:** sección de comentarios en la tarea con autocompletado de menciones, hilos, edición, Markdown sanitizado y aparición en vivo ([FLUJO §18](../FLUJO.md#18-comentarios-y-menciones)). El autocompletado ofrece solo las personas del recurso.
- **Tests primero:** `can.guest-people-list-limited` (E2E), `xss.markdown-fixtures` (E2E).
- **Commit:** `feat(web): ✨ comentar con menciones e hilos en vivo`

#### F3-T05 · Almacenamiento y subida de adjuntos
- [ ] Hecha
- **Hace:** interfaz `Storage` local, subida por streaming con corte a 25 MB, tipo real por bytes, clave UUID, cuota configurable y descarga con verificación de permisos ([TRD §12](../TRD.md#12-adjuntos-f3)). SVG y HTML nunca se sirven en línea; las claves se comprueban por prefijo dentro del directorio. Orden de escritura y borrado del archivo respecto a su fila según [TRD D41](../TRD.md#15-decisiones), para que las copias diarias restauren sin referencias rotas.
- **Tests primero:** `attachments.upload-requires-comment-level`, `attachments.download-requires-read`, `attachments.mime-spoofing`, `attachments.svg-and-html-never-inline`, `attachments.oversize-declared-vs-real`, `attachments.filename-path-traversal`, `attachments.path-outside-dir`, `attachments.quota-exceeded`.
- **Commit:** `feat(core): 🦺 subir adjuntos por streaming y verificar su tipo real`

#### F3-T06 · Adjuntos en la web y limpieza
- [ ] Hecha
- **Hace:** adjuntar en comentarios con progreso (también en móvil) y job del worker que limpia huérfanos. Huérfano es un adjunto sin comentario; el job no sale del volumen.
- **Tests primero:** `attachments.path-outside-dir` (job de limpieza), `mobile.touch-targets-min-size` (pantalla de comentario).
- **Commit:** `feat(web): ✨ adjuntar archivos a comentarios y limpiar huérfanos`

#### F3-T07 · Comentarios en CLI y MCP
- [ ] Hecha
- **Hace:** `foco comment list|add`, `foco task show --activity`, tools `list_comments` y `add_comment` con comentarios delimitados como datos.
- **Tests primero:** `adv.mcp.prompt-injection-comment`, `mcp.tools-scope-table` (28 tools).
- **Commit:** `feat(mcp): ✨ comentarios en el CLI y en las tools MCP`

**Listo cuando:** en una tarea se comenta con una mención, se responde en hilo y se adjunta un archivo desde escritorio y desde móvil; el comentario aparece en vivo en otra sesión; `foco comment add` y la tool `add_comment` crean comentarios que `list_comments` devuelve delimitados como datos; los tests de F3-T03 a F3-T07 en verde.

### Hito 3 · Notificaciones

**Objetivo:** avisos in-app y por email a partir de eventos de dominio, sin revelar nada a quien ya no puede verlo.

#### F3-T08 · Notificaciones en el núcleo y el worker
- [ ] Hecha
- **Hace:** tablas `notifications` y `notification_prefs` con los valores por defecto del TRD; job `event.process` que crea avisos para mencionados, asignados y observadores, nunca para quien actúa, verificando el acceso de cada destinatario.
- **Tests primero:** `notifications.no-leak-to-guest`, `notifications.rules-never-notify-actor`.
- **Commit:** `feat(worker): ✨ crear notificaciones a partir de eventos de dominio`

#### F3-T09 · Emails de notificación
- [ ] Hecha
- **Hace:** plantillas por tipo y envío según preferencias (por defecto, menciones y asignaciones), con el acceso verificado al enviar.
- **Tests primero:** `notifications.access-rechecked-on-send`, `xss.email-templates-escape` (plantillas nuevas).
- **Commit:** `feat(email): ✨ emails de notificación según preferencias`

#### F3-T10 · Notificaciones en la web
- [ ] Hecha
- **Hace:** campana con contador en vivo por el canal `user:`, `/notificaciones`, marcar leídas y `/ajustes/notificaciones` ([FLUJO §19](../FLUJO.md#19-notificaciones)). Se marcan leídas una a una o todas; las preferencias son de email por tipo.
- **Tests primero:** `notifications.markRead-foreign-returns-not-found`, `a11y.axe-pages`.
- **Commit:** `feat(web): ✨ campana, lista de notificaciones y preferencias por tipo`

**Listo cuando:** una mención, una asignación y un cambio en una tarea observada crean un aviso in-app, con el contador de la campana en vivo, solo para destinatarios con acceso y nunca para quien actúa; la mención y la asignación llegan además por email con las preferencias por defecto; los tests de F3-T08 a F3-T10 en verde.

### Hito 4 · Búsqueda, bitácora, papelera y cierre

**Objetivo:** búsqueda filtrada por permisos, bitácora, purga de la papelera, grupos nuevos de Mis tareas y la historia H4 de punta a punta.

#### F3-T11 · Búsqueda de texto completo
- [ ] Hecha
- **Hace:** `search_vector` con trigger e índice GIN en tareas y comentarios; consulta con el filtro de permisos en la misma sentencia; coincidencia exacta por clave. Las tareas en la papelera y las de proyectos archivados nunca aparecen ([PRD §12](../PRD.md#12-búsqueda)).
- **Tests primero:** `search.no-leak-property`, `search.query-injection`, `search.trash-hidden`.
- **Commit:** `feat(core): ✨ búsqueda de texto completo filtrada por permisos`

#### F3-T12 · Paleta de comandos y página de búsqueda
- [ ] Hecha
- **Hace:** `cmdk` con `Ctrl+K`, resultados y acciones, y `/buscar` en móvil ([FLUJO §20](../FLUJO.md#20-búsqueda)); el destino Buscar aparece en la navegación. Escribir una clave lleva directo a la tarea.
- **Tests primero:** `search.no-leak-property` (E2E con guest), `a11y.axe-pages`.
- **Commit:** `feat(web): ✨ paleta de comandos y búsqueda en móvil`

#### F3-T13 · Bitácora
- [ ] Hecha
- **Hace:** consulta de actividad por workspace, proyecto y tarea con cursor por `seq` y permisos de [TRD §7](../TRD.md#7-eventos-de-dominio); vistas en la web con "Angel, vía Claude Code". La del workspace la ven owner, admin y member; la de proyecto y tarea, quien puede leerlos hoy; una tarea purgada solo aparece a quien ve la actividad del workspace.
- **Tests primero:** `activity.guest-sees-only-granted`, `activity.purged-hidden-from-guests`.
- **Commit:** `feat(core): ✨ bitácora de workspace, proyecto y tarea con permisos`

#### F3-T14 · Eliminar para siempre y purga
- [ ] Hecha
- **Depende de:** F1-T18b.
- **Hace:** añade a la vista `/w/<slug>/papelera` que ya construye F1-T18b (lista y restaurar) "Eliminar para siempre" (owner y admin, solo en la web, con confirmación que nombra la tarea, [FLUJO §11](../FLUJO.md#11-papelera)), que es la purga manual, y job diario de purga a los 30 días; ambas conservan los eventos y ninguna se puede hacer con token.
- **Tests primero:** `trash.purge-rejects-token-auth`, `trash.purge-requires-manage`, `trash.purge-keeps-events`.
- **Commit:** `feat(worker): 👔 purgar la papelera a los 30 días y a mano`

#### F3-T15 · Grupos nuevos en Mis tareas
- [ ] Hecha
- **Hace:** "Observadas con actividad reciente" en `/me` ("Foco de hoy" ya llega en F2-T05). Va al final de Mis tareas, tras "Foco de hoy", y se oculta si está vacío.
- **Tests primero:** `trash.hidden-everywhere` (grupos nuevos), `activity.guest-sees-only-granted` (observadas).
- **Commit:** `feat(web): ✨ añadir Observadas a Mis tareas`

#### F3-T16 · Historia H4 de extremo a extremo
- [ ] Hecha
- **Hace:** test E2E de la historia H4 completa: compartir, aceptar con cuenta nueva, ver solo lo compartido, comentar con mención, notificación in-app y email.
- **Tests primero:** `can.guest-people-list-limited`, `notifications.no-leak-to-guest` (dentro del recorrido).
- **Commit:** `test(web): ✅ historia H4 completa de extremo a extremo`

#### F3-T17 · Cierre de la fase 3
- [ ] Hecha
- **Hace:** catálogo de F0 a F3 en verde y sesión de ataque manual centrada en guests, emails y búsqueda. Los hallazgos de la sesión quedan cubiertos por tests.
- **Tests primero:** los que salgan de la sesión manual.
- **Commit:** `test(core): ✅ cerrar F3 con la batería adversarial y el ataque manual`

**Listo cuando:** `Ctrl+K` y `/buscar` devuelven tareas y comentarios solo dentro de los permisos de quien busca y nunca de la papelera; la bitácora se ve en workspace, proyecto y tarea con el cliente de cada cambio; «Eliminar para siempre» y la purga a 30 días borran la tarea y conservan sus eventos; el E2E de F3-T16 pasa; F3-T17 hecha y la checklist de §5 completa.

## §4. Hallazgos conocidos

Ninguna hipótesis del [TRD §16](../TRD.md#16-hipótesis-por-verificar) se verifica en F3. Aquí se anotan los P2 y P3 que dejen las revisiones de Codex.

| # | Hallazgo | Cómo se verifica | Tarea |
|---|---|---|---|
| — | Sin hallazgos todavía. | — | — |

## §5. Checklist de salida

- [ ] Historia H4 de punta a punta ([PRD §2.3](../PRD.md#23-historias-de-usuario)), verificada por F3-T16.
- [ ] Todos los tests de F0 a F3 en verde ([TESTING-ADVERSARIAL §5](../TESTING-ADVERSARIAL.md#5-criterio-de-salida-por-fase)), con `trash.hidden-everywhere`, `mcp.tools-scope-table` y `a11y.axe-pages` cubriendo las superficies nuevas.
- [ ] Hallazgos de §4 resueltos o trasladados a una tarea de F4 con su motivo.
- [ ] Revisión de seguridad de §6 marcada como verificada.
- [ ] Sesión de ataque manual hecha (guests, emails y búsqueda) y sus hallazgos en el catálogo como tests.
- [ ] Documentación sincronizada con el código: PRD, TRD, FLUJO y este plan no afirman nada que el código no haga.
- [ ] Casilla F3 de [PRD §22](../PRD.md#22-checklist-de-salida) marcada en el commit de cierre; después, `develop` se fusiona a `main` ([cierre](./README.md#cierre-de-un-hito-y-de-una-fase)).

## §6. Revisión de seguridad (control → test)

| Control | Norma | Test |
|---|---|---|
| Compartir solo crea grants válidos, sobre recursos del propio workspace y con niveles existentes. | [PRD §5.6](../PRD.md#56-invitar-a-un-proyecto-o-tarea), [§6.4](../PRD.md#64-compartir-con-invitados) | `auth.grant-json-tampering`, `can.grant-on-foreign-workspace-resource-ignored` |
| Revocar un grant corta el acceso y las suscripciones en el momento. | [PRD §6.4](../PRD.md#64-compartir-con-invitados), [TRD §8](../TRD.md#8-tiempo-real) | `escalation.revoked-grant-mid-session`, `realtime.revoke-closes-subscriptions` |
| Un grant de tarea no abre su tablero; un grant `comment` no edita. | [PRD §5.2](../PRD.md#52-grant-guest--recurso--nivel), [§5.3](../PRD.md#53-alcance-de-un-grant) | `escalation.guest-task-grant-cannot-list-board`, `escalation.guest-comment-grant-cannot-edit-title` |
| Un guest solo ve como asignables y mencionables a las personas del recurso, sin emails. | [PRD §5.1](../PRD.md#51-membresía-cuenta--workspace-un-rol), [DP-06](../PRD.md#23-decisiones-de-producto) | `can.guest-people-list-limited` |
| Mencionar a quien no tiene acceso no notifica ni revela. | [PRD §11](../PRD.md#11-notificaciones) | `notifications.mention-without-access-ignored` |
| Una notificación nunca revela lo que el destinatario no puede ver, ni al crearla ni al enviar el email; nadie se notifica a sí mismo; los avisos ajenos no existen. | [PRD §11](../PRD.md#11-notificaciones) | `notifications.no-leak-to-guest`, `notifications.access-rechecked-on-send`, `notifications.rules-never-notify-actor`, `notifications.markRead-foreign-returns-not-found` |
| Subir exige nivel `comment`; descargar exige poder leer. | [PRD §5.2](../PRD.md#52-grant-guest--recurso--nivel), [TRD §12](../TRD.md#12-adjuntos-f3) | `attachments.upload-requires-comment-level`, `attachments.download-requires-read` |
| Tipo real por bytes; SVG y HTML nunca en línea. | [TRD §12](../TRD.md#12-adjuntos-f3) | `attachments.mime-spoofing`, `attachments.svg-and-html-never-inline` |
| Corte a 25 MB durante la subida y cuota por workspace. | [TRD §12](../TRD.md#12-adjuntos-f3) | `attachments.oversize-declared-vs-real`, `attachments.quota-exceeded` |
| Ninguna ruta de almacenamiento sale del directorio de adjuntos. | [TRD §12](../TRD.md#12-adjuntos-f3) | `attachments.filename-path-traversal`, `attachments.path-outside-dir` |
| La búsqueda nunca devuelve lo que `can()` niega ni tareas en la papelera, y trata la consulta como texto. | [PRD §12](../PRD.md#12-búsqueda), [§8.3](../PRD.md#83-papelera) | `search.no-leak-property`, `search.trash-hidden`, `search.query-injection` |
| La bitácora respeta los permisos de hoy; un guest no ve tareas purgadas. | [PRD §15](../PRD.md#15-bitácora), [TRD §7](../TRD.md#7-eventos-de-dominio) | `activity.guest-sees-only-granted`, `activity.purged-hidden-from-guests` |
| Purgar es de owner y admin, solo en la web y nunca con token. | [PRD §8.3](../PRD.md#83-papelera), [§5.7](../PRD.md#57-tokens-personales), [DP-16](../PRD.md#23-decisiones-de-producto) | `trash.purge-requires-manage`, `trash.purge-rejects-token-auth` |
| La purga conserva los eventos de la bitácora. | [PRD §8.3](../PRD.md#83-papelera), [D12](../TRD.md#15-decisiones) | `trash.purge-keeps-events` |
| Las tareas en la papelera siguen ocultas en las superficies nuevas. | [PRD §8.3](../PRD.md#83-papelera) | `trash.hidden-everywhere` |
| Comentarios y emails con contenido hostil se muestran sanitizados o escapados. | [PRD §8.1](../PRD.md#81-contenido), [§11](../PRD.md#11-notificaciones) | `xss.markdown-fixtures`, `xss.email-templates-escape` |
| Los comentarios que devuelve el MCP llegan delimitados como datos; las tools coinciden con la tabla y ninguna purga ni administra. | [PRD §14](../PRD.md#14-cli-y-mcp), [TRD §10](../TRD.md#10-cli-y-mcp) | `adv.mcp.prompt-injection-comment`, `mcp.tools-scope-table` |

Se marca verificada en la tarea de cierre (F3-T17).

## §9. Desvíos

| ID | Fecha | Documento y sección | Qué dice | Qué se hace | Por qué | Documento a corregir |
|---|---|---|---|---|---|---|
| — | — | — | Sin desvíos todavía. | — | — | — |

Los desvíos se numeran `DV-F3-01`, `DV-F3-02`…
