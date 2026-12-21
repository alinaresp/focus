# Glosario de Foco

Este archivo es la **única fuente** de los términos del dominio. Define cada palabra que usan el producto, el código y la documentación, y nada más. Si un documento o un componente necesita un término nuevo, primero se añade aquí.

Formato de cada entrada: **término** (identificador en código, si difiere), definición y, en *Evitar*, las palabras que no se usan para lo mismo. Los identificadores van en inglés; lo que ve una persona, en español.

## Acceso

**Cuenta** (`user`)
: Persona registrada con email verificado. Tiene un nombre, un handle, un avatar y una zona horaria (detectada al registrarse, editable), con la que se calculan "hoy", "esta semana" (de lunes a domingo) y las estadísticas por día. Solo los emails de `FOCO_SIGNUP_EMAILS` se registran sin invitación y pueden crear workspaces.
: *Evitar*: perfil, usuario (cuando se habla de la persona; "usuario" solo como término técnico de Better Auth).

**Handle** (`user.handle`)
: Nombre corto, único en la instalación, que identifica a una cuenta en menciones y en el CLI: `@angel`. Minúsculas, dígitos y guion bajo, de 3 a 30 caracteres. Se elige al registrarse y se puede cambiar.
: *Evitar*: alias, nick, username.

**Workspace** (`organization`)
: Contenedor de proyectos y personas. En la base es una organización de Better Auth.
: *Evitar*: organización, equipo, tenant.

**Clave de workspace** (`organization.key`)
: Prefijo de 2 a 5 letras mayúsculas, único en la instalación, que encabeza las claves de tarea (`FOC`). No cambia después de crearse.
: *Evitar*: slug (el slug es la parte de la URL, en minúsculas), código.

**Workspace activo**
: El workspace sobre el que actúa una sesión web o un token en cada petición. En la web lo fija el selector de workspace; en el CLI y el MCP, `foco workspace use`, la variable `FOCO_WORKSPACE` o la cabecera `X-Foco-Workspace`.
: *Evitar*: workspace actual, contexto.

**Membresía** (`member`)
: Relación entre una cuenta y un workspace, con exactamente un rol.
: *Evitar*: miembro (es la persona con rol `member`, no la relación), afiliación.

**Rol**
: Nivel de una membresía: `owner` (en la interfaz, *Propietario*), `admin` (*Administrador*), `member` (*Miembro*) o `guest` (*Invitado*). Hay exactamente un owner por workspace.
: *Evitar*: permiso, perfil.

**Guest** (`guest`; en la interfaz, *Invitado*)
: Cuenta con membresía que no ve nada por defecto. Solo accede a lo que le conceden grants y lo encuentra en "Compartido conmigo".
: *Evitar*: invitado externo, cliente, colaborador.

**Grant**
: Acceso puntual de un guest a un proyecto o a una tarea, con nivel `view` (*Ver*), `comment` (*Comentar*) o `edit` (*Editar*).
: *Evitar*: permiso, acceso compartido, share.

**Invitación**
: Oferta de membresía enviada por email, con un rol y, si el rol es `guest`, el grant que se creará al aceptarla.
: *Evitar*: convite, solicitud.

**Transferencia de propiedad**
: Operación por la que el owner cede ese rol a un admin del mismo workspace; el owner anterior pasa a admin.
: *Evitar*: cambio de dueño.

**Token personal** (`api_tokens`)
: Credencial de larga duración que una cuenta crea en la web para el CLI y el MCP. Vale para todos los workspaces de la cuenta y actúa sobre el workspace activo. Hereda los permisos de la cuenta y los restringe con scopes; nunca los amplía.
: *Evitar*: API key, PAT, clave de API.

**Scope**
: Restricción de un token personal: `read`, `write` o `pomodoro`. Un token sin `write` no modifica tareas.
: *Evitar*: alcance (en código siempre `scope`).

**Actor**
: Quien ejecuta una operación: una cuenta por sesión o por token, el sistema o una automatización. Toda verificación de permisos recibe un actor.
: *Evitar*: principal, usuario (el actor puede no ser una persona).

## Trabajo

**Proyecto**
: Agrupación de tableros dentro de un workspace, con nombre, slug y color. Se puede archivar.
: *Evitar*: space, área.

**Carpeta** (`folder`)
: Agrupación opcional de tableros dentro de un proyecto, solo para navegar. No tiene permisos propios ni página propia.
: *Evitar*: grupo, sección.

**Tablero** (`board`)
: Conjunto ordenado de columnas dentro de un proyecto. Una tarea pertenece a exactamente un tablero.
: *Evitar*: lista, vista.

**Columna** (`column`)
: Paso del trabajo dentro de un tablero, con nombre, color y categoría. Una tarea está en exactamente una columna.
: *Evitar*: estado, status, etapa.

**Categoría de columna**
: Clasificación fija de una columna, independiente de su nombre: `not_started`, `active`, `done` o `closed`. La usan las automatizaciones, las estadísticas y "Mis tareas".
: *Evitar*: tipo de estado, grupo.

**Tarea** (`task`)
: Unidad de trabajo dentro de una columna. Puede tener subtareas, asignados, tags, checklists, comentarios, adjuntos, campos personalizados y dependencias.
: *Evitar*: ticket, issue, ítem. *Tarjeta* es solo su representación en el tablero.

**Clave de tarea**
: Identificador público y dictable de una tarea: clave de workspace, guion y número correlativo por workspace (`FOC-42`). Es lo que aparece en URLs (`/t/FOC-42`), CLI y MCP. Internamente las tablas usan UUID v7.
: *Evitar*: ID (ambiguo con el UUID), número de tarea, referencia.

**Subtarea**
: Tarea con tarea padre. Hay un solo nivel: una subtarea no tiene subtareas. Vive en el mismo tablero que el padre, con su propia columna, y se transfiere con él. En el tablero no es una tarjeta propia (el padre muestra cuántas hay hechas); sí aparece en "Mis tareas" de quien la tiene asignada.
: *Evitar*: hija, tarea anidada.

**Vencimiento** (`due_date`, `due_time`)
: Fecha en la que la tarea debe estar hecha, con hora opcional, interpretada en la zona horaria de la cuenta que la mira. Una tarea está *vencida* si su fecha (y su hora, si la tiene) ya pasó y no está en una columna `done` o `closed`. La fecha de inicio sigue la misma forma.
: *Evitar*: deadline, fecha límite, plazo.

**Asignado**
: Cuenta responsable de una tarea. Una tarea puede tener varios.
: *Evitar*: responsable, dueño.

**Checklist**
: Lista de ítems marcables dentro de una tarea, sin columna ni asignado propios.
: *Evitar*: to-do, subtareas simples.

**Observador** (`watcher`)
: Cuenta suscrita a las notificaciones de una tarea, de forma manual o automática al crearla, comentarla o ser asignada.
: *Evitar*: watcher (solo en código), seguidor, suscriptor.

**Mover**
: Cambiar una tarea de columna o de posición **dentro del mismo tablero**.
: *Evitar*: arrastrar (es un gesto, no la operación).

**Transferir**
: Llevar una tarea, con sus subtareas, a **otro tablero o proyecto del mismo workspace**, conservando clave, asignados, tags, checklists y comentarios.
: *Evitar*: trasladar, migrar, mover (mover es dentro del tablero).

**Papelera**
: Estado de una tarea borrada lógicamente (`deleted_at`). Se puede restaurar durante 30 días; después el sistema la purga.
: *Evitar*: archivo (archivar es ocultar un proyecto sin intención de borrar), eliminado, trash.

**Purga**
: Borrado físico de una tarea de la papelera. La hace el sistema a los 30 días o una persona con rol `admin` u `owner` desde la web.
: *Evitar*: borrado definitivo (en la interfaz sí se dice "Eliminar para siempre").

**Mención**
: Referencia a una cuenta dentro de un comentario con su handle (`@ada`). Notifica a esa cuenta si tiene acceso a la tarea.
: *Evitar*: etiqueta, tag (un tag es otra cosa).

**Tag**
: Etiqueta de texto y color, definida por workspace, que se pone a tareas.
: *Evitar*: label, categoría.

## Foco

**Sesión de foco** (`pomodoro_sessions`)
: Intervalo de trabajo concentrado (`kind = 'focus'`), opcionalmente ligado a una tarea, cuyo tiempo se calcula desde marcas del servidor. Termina *completada* (llegó a cero o la persona la detuvo: cuenta los minutos reales) o *descartada* (`abandoned`; no cuenta).
: *Evitar*: pomodoro (es la técnica), timer, temporizador.

**Descanso** (`kind = 'break'`)
: Pausa entre sesiones de foco, corta o larga. Se guarda en la misma tabla, nunca se liga a una tarea y no suma tiempo dedicado.
: *Evitar*: break (solo en código).

**Ciclo de foco**
: Secuencia de sesiones de foco y descansos según los ajustes de la cuenta (por defecto 25/5/15 y descanso largo cada 4 focos).
: *Evitar*: ronda, serie.

**Tiempo dedicado**
: Suma de los minutos reales de las sesiones de foco completadas en una tarea (nunca descansos ni sesiones descartadas). Es el único registro de tiempo de Foco.
: *Evitar*: horas registradas, time tracking.

## Eventos

**Evento de dominio** (`events`)
: Registro inmutable de "algo pasó", escrito en la misma transacción que el cambio. Es la base del tiempo real, las notificaciones, las automatizaciones y la bitácora.
: *Evitar*: log, mensaje, notificación.

**Bitácora**
: Vista legible de los eventos de un workspace, proyecto o tarea: quién, qué, cuándo y desde qué cliente. En la interfaz se titula "Actividad".
: *Evitar*: historial, audit log.

**Cliente de origen** (`actor_client`)
: Desde dónde actuó el actor: `web`, `cli`, `mcp`, `system` o `automation`.
: *Evitar*: fuente, canal, plataforma.

**Notificación**
: Aviso para una cuenta derivado de un evento de dominio: in-app siempre y, según preferencias, también por email. En la navegación inferior del móvil, donde no cabe la palabra, la etiqueta es "Avisos". Los emails de cuenta (verificación, invitación, transferencia de propiedad) no son notificaciones: se envían siempre.
: *Evitar*: alerta, evento (el evento es la causa).

**Automatización**
: Regla "cuando X, hacer Y" de un workspace. Actúa con los permisos de quien la creó.
: *Evitar*: workflow, trigger (el disparador es solo la parte "cuando X").

## Clientes y operación

**Web** (`apps/web`)
: La aplicación Next.js que usan las personas en el navegador.

**Worker** (`apps/worker`)
: Servicio separado de la web, en su propio contenedor, que atiende los WebSocket, escucha los eventos de dominio y ejecuta los jobs. Corre sobre Bun.
: *Evitar*: servidor de tiempo real, daemon, background.

**Binario `foco`**
: Ejecutable nativo del CLI, compilado con Bun para cada sistema operativo. Incluye el servidor MCP (`foco mcp`).
: *Evitar*: script, paquete npm.

**Servidor MCP**
: Modo `foco mcp` del binario: expone operaciones de Foco como tools para asistentes de IA, por stdio.
: *Evitar*: plugin, integración de IA.
