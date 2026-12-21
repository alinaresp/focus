# Plan F3 · Colaboración

> Objetivo ([PRD §8](../PRD.md#8-fases-de-entrega)): compartir proyectos y tareas con guests desde la interfaz, comentarios con menciones e hilos, adjuntos, observadores, notificaciones in-app y por email, búsqueda, bitácora y papelera completa. Cierra la historia H4. Ciclo de cada tarea: [README del plan](./README.md).

| Hito | Tareas | Rama |
|---|---|---|
| 1 · Compartir con guests | T01–T02 | `fase-3/hito-1` |
| 2 · Comentarios y adjuntos | T03–T07 | `fase-3/hito-2` |
| 3 · Notificaciones | T08–T10 | `fase-3/hito-3` |
| 4 · Búsqueda, bitácora, papelera y cierre | T11–T17 | `fase-3/hito-4` |

---

## Hito 1 · Compartir con guests

### F3-T01 · Compartir y revocar desde un recurso
- [ ] Hecha
- **Hito:** 1.
- **Hace:** "Compartir" en proyecto y tarea con email y nivel; según la membresía existente, crea el grant, invita con grant o informa "Ya tiene acceso" ([FLUJO §17](../FLUJO.md#17-compartir-un-proyecto-o-una-tarea)); lista de accesos y revocación con `unsubscribed`.
- **Tests primero:** `auth.grant-json-tampering` (desde la interfaz), `escalation.revoked-grant-mid-session` (E2E), `can.grant-on-foreign-workspace-resource-ignored`.
- **Commit:**
  ```
  feat(web): 🛂 compartir proyectos y tareas con guests y revocar accesos

  - Grant directo para guests, invitación con grant para cuentas nuevas.
  - Owner, admin o member reciben "Ya tiene acceso" sin crear nada.
  - Revocar corta en el momento las suscripciones del guest.

  Tests: auth.grant-json-tampering, escalation.revoked-grant-mid-session,
    can.grant-on-foreign-workspace-resource-ignored
  Revisión: Codex (…)
  Refs: F3-T01
  ```

### F3-T02 · Compartido conmigo y experiencia del guest
- [ ] Hecha
- **Hito:** 1.
- **Hace:** `/compartido` con recursos de todos los workspaces, navegación de guest (Compartido, Buscar, Avisos), controles ocultos según nivel y aterrizaje correcto tras entrar ([FLUJO §16](../FLUJO.md#16-compartido-conmigo)).
- **Tests primero:** `escalation.guest-task-grant-cannot-list-board` (E2E), `escalation.guest-comment-grant-cannot-edit-title` (E2E), `a11y.axe-pages`.
- **Commit:**
  ```
  feat(web): ✨ añadir Compartido conmigo y navegación de guests

  - Recursos compartidos de todos los workspaces en una sola pantalla.
  - Controles ocultos (no deshabilitados) según el nivel del grant.

  Tests: escalation.guest-task-grant-cannot-list-board,
    escalation.guest-comment-grant-cannot-edit-title, a11y.axe-pages
  Revisión: Codex (…)
  Refs: F3-T02
  ```

---

## Hito 2 · Comentarios y adjuntos

### F3-T03 · Comentarios, hilos, menciones y observadores en el núcleo
- [ ] Hecha
- **Hito:** 2.
- **Hace:** tablas `comments`, `mentions`, `task_watchers`; crear, editar y borrar propios, moderar (owner y admin), responder en hilo; menciones por `@handle` solo de personas con acceso; observar y dejar de observar.
- **Tests primero:** `notifications.mention-without-access-ignored`, `xss.markdown-fixtures` (comentarios), `can.guest-people-list-limited`.
- **Commit:**
  ```
  feat(core): ✨ comentarios con hilos, menciones por handle y observadores

  - Solo se mencionan personas con acceso a la tarea; el resto queda como texto.
  - Owner y admin pueden borrar comentarios ajenos.
  - Personas asignables y mencionables limitadas al recurso para un guest.

  Tests: notifications.mention-without-access-ignored, xss.markdown-fixtures,
    can.guest-people-list-limited
  Revisión: Codex (…)
  Refs: F3-T03
  ```

### F3-T04 · Comentarios en la web
- [ ] Hecha
- **Hito:** 2.
- **Hace:** sección de comentarios en la tarea con autocompletado de menciones, hilos, edición, Markdown sanitizado y aparición en vivo ([FLUJO §18](../FLUJO.md#18-comentarios-y-menciones)).
- **Tests primero:** `can.guest-people-list-limited` (E2E), `xss.markdown-fixtures` (E2E).
- **Commit:**
  ```
  feat(web): ✨ comentar con menciones e hilos en vivo

  - Autocompletado de @handle con las personas del recurso.
  - Comentarios nuevos aparecen en vivo en otras sesiones.

  Tests: can.guest-people-list-limited, xss.markdown-fixtures
  Revisión: Codex (…)
  Refs: F3-T04
  ```

### F3-T05 · Almacenamiento y subida de adjuntos
- [ ] Hecha
- **Hito:** 2.
- **Hace:** interfaz `Storage` local, subida por streaming con corte a 25 MB, tipo real por bytes, clave UUID, cuota configurable y descarga con verificación de permisos ([TRD §12](../TRD.md#12-adjuntos-f3)).
- **Tests primero:** `attachments.upload-requires-comment-level`, `attachments.download-requires-read`, `attachments.mime-spoofing`, `attachments.svg-and-html-never-inline`, `attachments.oversize-declared-vs-real`, `attachments.filename-path-traversal`, `attachments.path-outside-dir`, `attachments.quota-exceeded`.
- **Commit:**
  ```
  feat(core): 🦺 subir adjuntos por streaming y verificar su tipo real

  - Corte a 25 MB durante la subida y cuota por workspace.
  - Tipo detectado por bytes; SVG y HTML nunca se sirven en línea.
  - Claves de almacenamiento UUID con comprobación de prefijo.

  Tests: attachments.upload-requires-comment-level, attachments.download-requires-read,
    attachments.mime-spoofing, attachments.svg-and-html-never-inline,
    attachments.oversize-declared-vs-real, attachments.filename-path-traversal,
    attachments.path-outside-dir, attachments.quota-exceeded
  Revisión: Codex (…)
  Refs: F3-T05
  ```

### F3-T06 · Adjuntos en la web y limpieza
- [ ] Hecha
- **Hito:** 2.
- **Hace:** adjuntar en comentarios con progreso (también en móvil) y job del worker que limpia huérfanos.
- **Tests primero:** `attachments.path-outside-dir` (job de limpieza), `mobile.touch-targets-min-size` (pantalla de comentario).
- **Commit:**
  ```
  feat(web): ✨ adjuntar archivos a comentarios y limpiar huérfanos

  - Subida con progreso desde escritorio y móvil.
  - Job del worker que borra adjuntos sin comentario dentro del volumen.

  Tests: attachments.path-outside-dir, mobile.touch-targets-min-size
  Revisión: Codex (…)
  Refs: F3-T06
  ```

### F3-T07 · Comentarios en CLI y MCP
- [ ] Hecha
- **Hito:** 2.
- **Hace:** `foco comment list|add`, `foco task show --activity`, tools `list_comments` y `add_comment` con comentarios delimitados como datos.
- **Tests primero:** `adv.mcp.prompt-injection-comment`, `mcp.tools-scope-table` (28 tools).
- **Commit:**
  ```
  feat(mcp): ✨ comentarios en el CLI y en las tools MCP

  - foco comment list|add y task show --activity.
  - list_comments y add_comment; cada comentario va delimitado como dato.

  Tests: adv.mcp.prompt-injection-comment, mcp.tools-scope-table
  Revisión: Codex (…)
  Refs: F3-T07
  ```

---

## Hito 3 · Notificaciones

### F3-T08 · Notificaciones en el núcleo y el worker
- [ ] Hecha
- **Hito:** 3.
- **Hace:** tablas `notifications` y `notification_prefs` con los valores por defecto del TRD; job `event.process` que crea avisos para mencionados, asignados y observadores, nunca para quien actúa, verificando el acceso de cada destinatario.
- **Tests primero:** `notifications.no-leak-to-guest`, `notifications.rules-never-notify-actor`.
- **Commit:**
  ```
  feat(worker): ✨ crear notificaciones a partir de eventos de dominio

  - Destinatarios: mencionados, asignados y observadores con acceso.
  - Quien actúa nunca recibe su propio aviso.

  Tests: notifications.no-leak-to-guest, notifications.rules-never-notify-actor
  Revisión: Codex (…)
  Refs: F3-T08
  ```

### F3-T09 · Emails de notificación
- [ ] Hecha
- **Hito:** 3.
- **Hace:** plantillas por tipo y envío según preferencias (por defecto, menciones y asignaciones), con el acceso verificado al enviar.
- **Tests primero:** `notifications.access-rechecked-on-send`, `xss.email-templates-escape` (plantillas nuevas).
- **Commit:**
  ```
  feat(email): ✨ emails de notificación según preferencias

  - Activados por defecto para menciones y asignaciones.
  - El acceso se vuelve a comprobar en el momento del envío.

  Tests: notifications.access-rechecked-on-send, xss.email-templates-escape
  Revisión: Codex (…)
  Refs: F3-T09
  ```

### F3-T10 · Notificaciones en la web
- [ ] Hecha
- **Hito:** 3.
- **Hace:** campana con contador en vivo por el canal `user:`, `/notificaciones`, marcar leídas y `/ajustes/notificaciones` ([FLUJO §19](../FLUJO.md#19-notificaciones)).
- **Tests primero:** `notifications.markRead-foreign-returns-not-found`, `a11y.axe-pages`.
- **Commit:**
  ```
  feat(web): ✨ campana, lista de notificaciones y preferencias por tipo

  - Contador en vivo por el canal user.
  - Marcar leídas una a una o todas; preferencias de email por tipo.

  Tests: notifications.markRead-foreign-returns-not-found, a11y.axe-pages
  Revisión: Codex (…)
  Refs: F3-T10
  ```

---

## Hito 4 · Búsqueda, bitácora, papelera y cierre

### F3-T11 · Búsqueda de texto completo
- [ ] Hecha
- **Hito:** 4.
- **Hace:** `search_vector` con trigger e índice GIN en tareas y comentarios; consulta con el filtro de permisos en la misma sentencia; coincidencia exacta por clave.
- **Tests primero:** `search.no-leak-property`, `search.query-injection`, `search.trash-hidden`.
- **Commit:**
  ```
  feat(core): ✨ búsqueda de texto completo filtrada por permisos

  - tsvector e índice GIN en tareas y comentarios.
  - El filtro de acceso va en la misma consulta; la papelera nunca aparece.

  Tests: search.no-leak-property, search.query-injection, search.trash-hidden
  Revisión: Codex (…)
  Refs: F3-T11
  ```

### F3-T12 · Paleta de comandos y página de búsqueda
- [ ] Hecha
- **Hito:** 4.
- **Hace:** `cmdk` con `Ctrl+K`, resultados y acciones, y `/buscar` en móvil ([FLUJO §20](../FLUJO.md#20-búsqueda)); el destino Buscar aparece en la navegación.
- **Tests primero:** `search.no-leak-property` (E2E con guest), `a11y.axe-pages`.
- **Commit:**
  ```
  feat(web): ✨ paleta de comandos y búsqueda en móvil

  - Ctrl+K busca tareas y comentarios y ofrece acciones.
  - Escribir una clave lleva directo a la tarea.

  Tests: search.no-leak-property, a11y.axe-pages
  Revisión: Codex (…)
  Refs: F3-T12
  ```

### F3-T13 · Bitácora
- [ ] Hecha
- **Hito:** 4.
- **Hace:** consulta de actividad por workspace, proyecto y tarea con cursor por `seq` y permisos de [TRD §7](../TRD.md#7-eventos-de-dominio); vistas en la web con "Angel, vía Claude Code".
- **Tests primero:** `activity.guest-sees-only-granted`, `activity.purged-hidden-from-guests`.
- **Commit:**
  ```
  feat(core): ✨ bitácora de workspace, proyecto y tarea con permisos

  - Workspace: owner, admin y member; proyecto y tarea: quien puede leerlos hoy.
  - Tareas purgadas solo visibles para quien ve la actividad del workspace.

  Tests: activity.guest-sees-only-granted, activity.purged-hidden-from-guests
  Revisión: Codex (…)
  Refs: F3-T13
  ```

### F3-T14 · Vista de papelera y purga
- [ ] Hecha
- **Hito:** 4.
- **Hace:** `/w/<slug>/papelera` con restaurar y "Eliminar para siempre" (owner y admin, solo en la web), y job de purga a los 30 días que conserva los eventos.
- **Tests primero:** `trash.purge-rejects-token-auth`, `trash.purge-requires-manage`, `trash.purge-keeps-events`.
- **Commit:**
  ```
  feat(worker): 👔 purgar la papelera a los 30 días y a mano

  - Job diario de purga; la bitácora conserva los eventos.
  - Eliminar para siempre solo para owner y admin y nunca con token.

  Tests: trash.purge-rejects-token-auth, trash.purge-requires-manage, trash.purge-keeps-events
  Revisión: Codex (…)
  Refs: F3-T14
  ```

### F3-T15 · Grupos nuevos en Mis tareas
- [ ] Hecha
- **Hito:** 4.
- **Hace:** "Foco de hoy" y "Observadas con actividad reciente" en `/me`.
- **Tests primero:** `trash.hidden-everywhere` (grupos nuevos), `activity.guest-sees-only-granted` (observadas).
- **Commit:**
  ```
  feat(web): ✨ añadir Foco de hoy y Observadas a Mis tareas

  - Grupos al final de Mis tareas, ocultos si están vacíos.

  Tests: trash.hidden-everywhere, activity.guest-sees-only-granted
  Revisión: Codex (…)
  Refs: F3-T15
  ```

### F3-T16 · Historia H4 de extremo a extremo
- [ ] Hecha
- **Hito:** 4.
- **Hace:** test E2E de la historia H4 completa: compartir, aceptar con cuenta nueva, ver solo lo compartido, comentar con mención, notificación in-app y email.
- **Tests primero:** `can.guest-people-list-limited`, `notifications.no-leak-to-guest` (dentro del recorrido).
- **Commit:**
  ```
  test(web): ✅ historia H4 completa de extremo a extremo

  - Invitación, aceptación, acceso limitado, mención y notificación.

  Tests: can.guest-people-list-limited, notifications.no-leak-to-guest
  Revisión: Codex (…)
  Refs: F3-T16
  ```

### F3-T17 · Cierre de la fase 3
- [ ] Hecha
- **Hito:** 4.
- **Hace:** catálogo de F0 a F3 en verde y sesión de ataque manual centrada en guests, emails y búsqueda.
- **Tests primero:** los que salgan de la sesión manual.
- **Commit:**
  ```
  test(core): ✅ cerrar F3 con la batería adversarial y el ataque manual

  - Catálogo de F0 a F3 en verde.
  - Hallazgos con guests, emails y búsqueda cubiertos por tests.

  Tests: catálogo F0-F3 completo + nuevos de la sesión manual
  Revisión: Codex (…)
  Refs: F3-T17
  ```
