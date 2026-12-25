---
scope: producto
tipo: prd
---

# PRD — Foco

**Producto:** Foco · **Alcance:** fases F0 a F5 · **Última actualización:** 2026-12-24
**Estado:** fuente única normativa de producto. Qué está construido, en el [README](../README.md); qué fase está cerrada, en §22.

> **Enmienda de formato (2026-12-21):** el PRD adopta la estructura de documento normativo: objetivos con identificador y métrica, reglas por área con su fase, criterios de aceptación, checklist de salida y tabla de decisiones de producto (`DP`). Las reglas no cambian, salvo la que añade DP-18 (papelera mínima en F1).

## 1. Autoridad del documento

Este PRD dice **qué** se construye, **para quién** y **qué puede hacer cada uno**. Dentro de esas preguntas prevalece sobre el resto de la documentación:

| Pregunta | Manda | Si choca con este PRD |
|---|---|---|
| Qué hace algo, para quién, qué se ve, quién puede | Este PRD | — |
| Cómo se construye: stack, datos, protocolos, decisiones técnicas | [TRD](./TRD.md) | Se corrige el que esté mal y se registra la decisión (aquí `DP`, allí `D`) |
| Términos | [CONTEXT](../CONTEXT.md) | Gana CONTEXT en el nombre; el PRD se corrige |
| Recorridos pantalla a pantalla | [FLUJO](./FLUJO.md) | Gana el PRD; FLUJO se corrige |
| Orden y alcance del trabajo | [planes](./plan/README.md) | Gana el PRD: un plan es ejecución, no norma |

Cada dato vive en un solo sitio ([ESTANDARES §8](./ESTANDARES.md#8-fuente-única-de-cada-dato)). Cuando este PRD necesita un dato técnico (tablas, rutas de API, variables, versiones), enlaza a su fuente en vez de copiarlo (§17).

**Cómo cambia una regla.** Se tacha la anterior (~~así~~), se escribe la nueva a continuación con su fecha y el `DP` que la cambia, y la decisión entra en la tabla de §23. Lo tachado se conserva como historia.

---

## 2. Contexto y problema

### 2.1. Qué es

Foco es un gestor de proyectos y tareas con tres diferenciadores:

1. **Kanban en tiempo real.** El tablero se actualiza en vivo entre sesiones, sin recargar.
2. **Pomodoro ligado a tareas.** Las sesiones de foco se asocian a una tarea, siguen un ciclo configurable y producen el tiempo dedicado y estadísticas exportables.
3. **Operable desde la terminal y por asistentes de IA.** Un binario `foco` (CLI) y su servidor MCP hacen lo mismo que la web, con las mismas reglas de permisos, usando claves de tarea dictables como `FOC-42`.

Todo lo demás (workspaces con invitados, carpetas, comentarios, campos personalizados, automatizaciones, búsqueda, bitácora) existe para que esos tres diferenciadores funcionen sobre un producto completo y creíble.

### 2.2. Para quién

- **Autor y quien más lo usa:** Angel, que lo usa a diario desde el celular, el escritorio, la terminal y Claude.
- **Invitados puntuales:** un cliente que revisa un proyecto o alguien que ayuda en una tarea concreta.
- **Lectores del repositorio:** reclutadores y desarrolladores que evalúan criterio de arquitectura, calidad y capacidad de terminar un producto. Es un proyecto de portafolio de código abierto.

No es un SaaS: no hay registro abierto al público, ni planes de pago, ni múltiples clientes de pago.

### 2.3. Historias de usuario

Toda funcionalidad sirve al menos a una historia. Si no sirve a ninguna, es candidata a recortarse.

**H1. Mañana de trabajo desde el celular.**
Angel abre Foco en el teléfono mientras desayuna. Aterriza en "Mis tareas": lo vencido, lo de hoy y lo de la semana. Entra al tablero del proyecto activo, ve una columna por pantalla, desliza a "En progreso" y arrastra una tarea a "Hecho" con el pulgar, o usa "Mover a". Todo responde al tacto sin zoom ni scroll horizontal accidental.

**H2. Sesión de foco desde la terminal.**
En el escritorio, Angel escribe `foco task list --mine --due today`, elige una tarea y corre `foco pomodoro start --task FOC-42 --wait`. Veinticinco minutos después la terminal suena y aparece una notificación del sistema; la sesión queda en la tarea y en las estadísticas, y Foco propone el descanso. En otra pestaña, `foco board watch` muestra el tablero moviéndose cuando un invitado cambia algo.

**H3. Claude opera el tablero.**
Angel le pide a Claude Code: "revisa qué vence esta semana, mueve a 'Review' lo que ya está en PR, marca la checklist de despliegue de FOC-42 y empieza una sesión de foco para la más urgente". Claude usa las tools MCP de Foco; los cambios aparecen de inmediato en la web abierta en el otro monitor y la bitácora registra que los hizo Claude con el token de Angel.

**H4. Un cliente revisa un proyecto.**
Angel invita por email a un cliente a ver y comentar solo el proyecto "Sitio web". El cliente crea su cuenta desde la invitación, ve ese proyecto en "Compartido conmigo" y nada más, comenta en una tarea mencionando a `@angel`, y Angel recibe la notificación in-app y por email.

---

## 3. Objetivos

| ID | Objetivo | Métrica de éxito | Fase |
|---|---|---|---|
| O-01 | Tablero en tiempo real entre sesiones. | Un cambio aparece en otra sesión en menos de **500 ms (p95)**, sin recargar (criterio C1, §19.1). | F1 |
| O-02 | Un asistente de IA opera Foco por MCP. | Claude conectado con `foco mcp` lista, crea y mueve tareas por su clave y la web lo refleja con la latencia de O-01 (C2). | F2 |
| O-03 | Todo el trabajo diario se puede hacer desde la terminal. | Un script completa login con token, crear, mover y una sesión de foco sin navegador; `board watch` refleja cambios en menos de 1 s (C3). | F2 |
| O-04 | Móvil primero y operable por teclado. | A 375 px, una columna por pantalla y arrastre táctil; tablero completo por teclado; Lighthouse ≥ 95 y cero violaciones de axe (C4). | F1 |
| O-05 | Cualquiera levanta el proyecto sin cuentas externas. | Una persona ajena lo levanta con Docker en menos de 10 minutos (C5). | F1 |
| O-06 | El contador de foco no miente. | Tras 25 minutos con pausas y la pestaña en segundo plano, desvío menor de 1 s frente al servidor (C6). | F2 |
| O-07 | Ningún invitado ve lo que no se le compartió. | Los tests de [TESTING-ADVERSARIAL §4.2 y §4.3](./TESTING-ADVERSARIAL.md#42-permisos-can-y-escalada) con fase igual o anterior a la actual en verde, sobre los clientes que existan ([criterio de salida](./TESTING-ADVERSARIAL.md#5-criterio-de-salida-por-fase)). | F0 |
| O-08 | Una arquitectura que se puede leer. | Permisos solo en `can()` de `core`; cada mutación emite su evento en la misma transacción ([ESTANDARES §1](./ESTANDARES.md#1-reglas-no-negociables)), comprobado por los tests de cada fase. | F0 |
| O-09 | La documentación dice la verdad. | Al cerrar cada fase, nada de lo documentado como hecho carece de test ([ESTANDARES §10](./ESTANDARES.md#10-definición-de-hecho)). | F0 |

### 3.1. No objetivos

- Escala multi-cliente pública, registro abierto al público, demo pública, facturación o planes.
- Paridad total con ClickUp: se implementa la profundidad necesaria para que el producto sea coherente, no exhaustivo.
- PWA instalable, funcionamiento offline y push del navegador (F5).
- Proyectos privados dentro de un workspace y grants por carpeta (F5; el modelo los admite).
- Editor de texto enriquecido: descripciones y comentarios son Markdown con vista previa.
- Registro de tiempo manual: el tiempo dedicado sale solo de las sesiones de foco.
- Transferir tareas entre workspaces.
- Administrar desde el CLI o el MCP (§16).

### 3.2. Anti-objetivos (fracasos aunque "funcione")

- Que un invitado vea algo que no se le compartió, por cualquier cliente (web, CLI, MCP, WebSocket, email, búsqueda).
- Que el contador de foco mienta: se desvía, cuenta en segundo plano de forma distinta o depende del reloj del cliente.
- Que un asistente de IA ejecute instrucciones escritas dentro de una tarea o comentario.
- Que la documentación afirme algo que el código no hace.

---

## 4. Fases de entrega

Se trabaja una fase a la vez y no se empieza la siguiente sin cumplir la checklist de salida de la actual (§22). Cada fase tiene su plan en [docs/plan/](./plan/README.md).

| Fase | Contenido | Cierra |
|---|---|---|
| **F0. Fundaciones** | Monorepo, contenedores de desarrollo y producción, web y worker, Better Auth con verificación de email, workspaces con clave, roles, invitaciones, transferencia de propiedad, borrar workspace, registro limitado a la lista permitida, función de permisos con grants (tabla, verificación e invitación con grant en el núcleo, sin interfaz para compartir), eventos de dominio con tiempo real básico, despliegue en Coolify, CI. | Registro, invitación y despliegue funcionando. |
| **F1. Tareas y Kanban en tiempo real** | Proyectos, carpetas, tableros, columnas, tareas con clave, subtareas, asignados, tags, checklists, mover y transferir, papelera (enviar, restaurar y vista mínima). Vistas tablero, lista y "Mis tareas". Arrastre, "Mover a" y atajos. Suscripciones, presencia y reconexión. Móvil primero. | O-01, O-04 y O-05 (C1, C4 y C5). |
| **F2. Foco, CLI y MCP** | Ajustes y ciclo de foco, sesiones con pausa, avisos, estadísticas y CSV, tiempo dedicado. Tokens personales. Binario `foco` con `board watch` y `pomodoro start --wait`. `foco mcp`. | O-02, O-03 y O-06 (C2, C3 y C6). Los tres diferenciadores completos. |
| **F3. Colaboración** | Comentarios, menciones, hilos, adjuntos, observadores, notificaciones in-app y email, grants a proyecto y tarea con "Compartido conmigo", purga de papelera, búsqueda, bitácora. Comandos y tools de comentarios. | Historia H4. |
| **F4. Profundidad** | Campos personalizados, dependencias, automatizaciones, recurrencias, calendario y gantt, avisos de vencimiento. Comandos y tools de búsqueda, notificaciones, campos y dependencias. | Alcance completo. |
| **F5. Futuro** | Interfaz en inglés, PWA y push, MCP remoto con OAuth, login del CLI por código de dispositivo, proyectos privados, grants por carpeta, almacenamiento de adjuntos compatible con S3. | Se decide al cerrar F4. |

---

## 5. Modelo de acceso

Dos mecanismos y una sola función de verificación, compartida por web, worker, CLI y MCP. Su implementación está en [TRD §6](./TRD.md#6-permisos).

### 5.1. Membresía (cuenta ↔ workspace, un rol)

| Rol | Puede |
|---|---|
| `owner` | Todo, incluido borrar el workspace y transferir la propiedad. Exactamente uno (DP-11). |
| `admin` | Todo salvo borrar el workspace o transferir la propiedad: miembros, invitaciones, grants, archivar proyectos, columnas, borrar tableros y carpetas vacíos, automatizaciones, purga manual. |
| `member` | Ver y editar todos los proyectos del workspace; crear y renombrar proyectos, carpetas, tableros y tags (DP-02). Ve nombre, handle y avatar de los demás para asignar y mencionar, pero no sus emails, roles ni invitaciones (DP-06). No gestiona personas ni configuración. |
| `guest` | Nada por defecto. Solo lo que le concede un grant. |

### 5.2. Grant (guest ↔ recurso ↔ nivel)

| Nivel | Permite |
|---|---|
| `view` | Ver el recurso y lo que contiene. |
| `comment` | Lo anterior, más comentar, adjuntar y ser mencionado. |
| `edit` | Lo anterior, más crear tareas y subtareas (si el grant es de proyecto), mover, cambiar campos y asignados, y enviar a la papelera; transferir solo entre tableros del mismo proyecto compartido. Nunca crea proyectos, carpetas ni tableros, ni gestiona columnas, ajustes o accesos. |

### 5.3. Alcance de un grant

Sobre un proyecto cubre sus carpetas, tableros y tareas. Sobre una tarea cubre sus subtareas, checklists, comentarios y adjuntos, pero **no** su tablero: el guest llega por `/t/FOC-42` y la ve a pantalla completa.

### 5.4. Verificación

1. Se busca la membresía en el workspace del recurso.
2. Con `owner`, `admin` o `member` se responde por rol.
3. Con `guest` se reúnen los grants que le aplican: sobre la tarea, sobre su tarea padre y sobre su proyecto. La acción se permite si **cualquiera** de ellos la autoriza: los grants se suman, y un grant `view` sobre la tarea no quita el `edit` del proyecto (DP-12).
4. Sin membresía o sin grant, el recurso no existe para esa cuenta: **404, nunca 403**, para no revelar que existe. Solo se responde 403 cuando el actor ya puede ver el recurso y le falta el nivel para la acción.

### 5.5. Workspace del recurso y workspace activo

Una operación sobre un recurso existente (abrir `/t/OTR-5`, mover `OTR-5` desde el CLI) se verifica siempre en el workspace de ese recurso, que la clave identifica. Si la cuenta tiene acceso, funciona aunque su workspace activo sea otro, y en la web el workspace activo cambia al del recurso. El workspace activo solo decide dónde se crea algo y qué abarcan los listados, "Mis tareas" y la búsqueda. "Compartido conmigo" reúne los grants de todos los workspaces.

### 5.6. Invitar a un proyecto o tarea

Es una invitación con rol `guest` y el grant adjunto. Al aceptar se crean la membresía (si no existía) y el grant, que se suma a los que ya tuviera, sin quedar nunca una mitad sin la otra (cómo, en el TRD). Si la persona ya es guest de ese workspace, el grant se crea directamente sin invitación; si es owner, admin o member, ya ve el recurso y no hace falta grant.

### 5.7. Tokens personales

Valen para toda la cuenta y actúan sobre el workspace activo de cada petición (DP-05). Heredan los permisos de la cuenta en ese workspace y los restringen con scopes (`read`, `write`, `pomodoro`). Ningún token administra: no invita, no gestiona miembros ni grants, no crea tokens, no archiva ni borra estructura y no purga. Sí crea proyectos, carpetas y tableros con el scope `write`, igual que un member.

---

## 6. Cuentas, workspaces y acceso

Recorridos: [FLUJO §1 a §5](./FLUJO.md#f0--acceso).

### 6.1. Registro y sesión

1. Registro con email y contraseña, verificación de email obligatoria, handle único y zona horaria detectada del navegador y editable. *(F0)*
2. Solo se registran los emails de la lista permitida de la instancia o con una invitación pendiente y no caducada; el resto recibe el mismo mensaje neutro que un registro correcto (DP-01, DP-13). *(F0)*
3. Ninguna respuesta revela si un email tiene cuenta: registro y recuperación de contraseña responden siempre lo mismo. *(F0)*
4. Mientras el email no está verificado, cualquier ruta lleva a verificar, con reenvío limitado a uno por minuto. *(F0)*
5. Recuperar contraseña: el enlace sirve una vez y caduca a la hora; fijar la contraseña nueva cierra las demás sesiones *(F0)* y revoca los tokens personales (DP-21) *(F2)*.
6. Los emails de cuenta (verificación, invitación, recuperación, transferencia de propiedad) no son notificaciones: se envían siempre. *(F0)*

### 6.2. Workspaces

1. Una cuenta puede tener varios workspaces; cada uno con su clave de 2 a 5 letras, que prefija las claves de sus tareas. *(F0)*
2. Solo las cuentas de la lista permitida crean workspaces; para el resto la opción no aparece y la ruta responde 404 (DP-01). *(F0)*
3. Selector de workspace activo. *(F0)*
4. Borrar un workspace: solo el owner, confirmando con su clave. Sus ex-miembros dejan de verlo en el acto, también en sesiones abiertas. *(F0)*

### 6.3. Personas, roles y propiedad

1. Owner y admin invitan por email a nivel workspace con un rol, cancelan invitaciones pendientes, quitan miembros y cambian roles. Quitar a alguien, o que deje de ser admin, cancela también las invitaciones pendientes que envió. *(F0)*
2. Quitar a alguien borra sus grants en ese workspace y le cierra en ese momento las suscripciones en vivo a ese workspace. *(F0)*
3. Exactamente un owner. Solo cambia de manos por transferencia a un admin; quitar al owner, cambiar su rol o que abandone el workspace se rechaza (DP-11). *(F0)*
4. Owner y admin ven nombre, handle, email, rol, grants e invitaciones; un member ve solo nombre, handle y avatar, sin acciones; un guest no ve la pantalla de personas (DP-06). *(F0)*

### 6.4. Compartir con invitados

1. Invitar a un proyecto o a una tarea concreta como guest con un nivel `view`, `comment` o `edit`, y revocar grants. En F0 existen el grant, su verificación y la invitación con grant en el núcleo; la interfaz para compartir llega en F3. *(F0 núcleo, F3 interfaz)*
2. "Compartido conmigo" reúne lo compartido con la cuenta en todos los workspaces. Versión mínima en F0 (DP-14), completa en F3. *(F0, F3)*

### 6.5. Tokens personales

1. De toda la cuenta, con scopes `read`, `write` y `pomodoro`, caducidad opcional y revocación desde la web (§5.7). Se muestran una sola vez al crearlos. *(F2)*

---

## 7. Proyectos, carpetas y tableros

Recorridos: [FLUJO §6 a §8](./FLUJO.md#f1--tareas-y-kanban-historia-h1).

1. Proyectos con varios tableros; carpetas opcionales para agruparlos. Owner, admin y member crean y renombran proyectos, carpetas, tableros y tags (DP-02). *(F1)*
2. Archivar y desarchivar proyectos (owner y admin): un proyecto archivado queda de solo lectura y sale de "Mis tareas", de la búsqueda y de los listados del CLI y del MCP. *(F1)*
3. Los proyectos no se borran; los tableros y las carpetas solo se borran vacíos (DP-17). *(F1)*
4. Columnas configurables por tablero (owner y admin), cada una con su categoría. *(F1)*
5. Vistas de tablero (Kanban) y de lista con filtros y orden compartibles por URL. *(F1)*
6. "Mis tareas" (`/me`): tareas asignadas a mí y sin terminar en Vencidas, Hoy, Esta semana, Más adelante y Sin fecha (DP-19), calculadas en la zona horaria de la cuenta. Es la pantalla de inicio en móvil. Versión mínima en F0 (DP-14); completa en F1; "Foco de hoy" en F2; "Observadas con actividad reciente" en F3. *(F0, F1, F2, F3)*
7. Vistas de calendario y gantt. *(F4)*

---

## 8. Tareas

Recorridos: [FLUJO §9 a §11](./FLUJO.md#9-tarea).

### 8.1. Contenido

1. Clave pública `FOC-42`, correlativa por workspace, estable al transferir; se usa en URLs (`/t/FOC-42`), CLI y MCP (DP-09). *(F1)*
2. Título, descripción en Markdown con vista previa, prioridad, fecha de inicio y vencimiento (fecha con hora opcional, DP-03), estimación. *(F1)*
3. Subtareas de un solo nivel, que se ven dentro de la tarea padre y no como tarjetas propias del tablero (DP-04). *(F1)*
4. Varios asignados, tags y checklists. *(F1)*
5. Tiempo dedicado junto a la estimación, calculado solo desde las sesiones de foco. *(F2)*
6. Observadores. *(F3)*
7. Comentarios en Markdown con menciones por `@handle` (DP-07), respuestas en hilo y adjuntos. *(F3)*
8. Campos personalizados: texto, número, fecha, casilla y lista desplegable. *(F4)*
9. Dependencias: `blocks`, `blocked_by`, `relates_to`, `duplicates`. *(F4)*

### 8.2. Mover y transferir

1. Mover entre columnas con arrastre (ratón y táctil), con el menú "Mover a" y con atajos de teclado. *(F1)*
2. Transferir a otro tablero o proyecto del mismo workspace conservando clave, subtareas, asignados, tags, checklists y comentarios. *(F1)*

### 8.3. Papelera

1. Enviar a la papelera también envía sus subtareas; restaurar las restaura juntas, en su columna original o en la primera si ya no existe. *(F1)*
2. Una tarea en la papelera no aparece en ningún listado, tablero, búsqueda, cliente ni notificación. Solo la alcanzan la vista de papelera, `/t/<clave>` (para quien podía leerla, con "Restaurar" si puede escribir) y la acción de restaurar. *(F1)*
3. ~~Vista de papelera desde F3.~~ **Vista de papelera mínima en F1:** lista de lo enviado a la papelera en el workspace activo, filtrada por permisos, con "Restaurar". La purga y "Eliminar para siempre" siguen en F3 (DP-18, 2026-12-21). *(F1)*
4. Purga automática a los 30 días y purga manual (owner y admin), solo desde la web. La bitácora sobrevive a la purga. *(F3)*

---

## 9. Tiempo real

1. El tablero refleja en vivo movimientos, transferencias, altas, cambios de campos y checklists *(F1)*, y comentarios *(F3)*.
2. Presencia: quién está viendo un tablero o una tarea. *(F1)*
3. Reconexión automática con puesta al día; si el hueco es grande, recarga controlada de los datos. *(F1)*
4. Perder el acceso (quitar a alguien, revocar un grant, borrar el workspace, cerrar la sesión) corta las suscripciones en el acto: nadie sigue recibiendo eventos de lo que ya no ve. *(F0 base, F1 completo)*

Protocolo: [TRD §8](./TRD.md#8-tiempo-real).

---

## 10. Foco

Recorridos: [FLUJO §12](./FLUJO.md#12-foco-en-la-web).

1. Ajustes por cuenta: minutos de foco, descanso corto, descanso largo, cada cuántos focos el largo, inicio automático y sonido. Valores iniciales 25/5/15/4. *(F2)*
2. Sesiones de foco, opcionalmente ligadas a una tarea, y descansos, con duración ajustable. Una sola sesión activa por cuenta. "Detener" termina la sesión y cuenta los minutos reales; "Descartar" la anula sin contar. *(F2)*
3. Pausar y reanudar, con el tiempo calculado desde marcas del servidor, nunca desde el reloj del cliente. *(F2)*
4. Aviso al terminar: sonido y notificación del navegador si la pestaña está abierta; campana y notificación del sistema en el CLI. *(F2)*
5. Estadísticas por cuenta en todos sus workspaces, con filtros por workspace, tarea y rango de fechas, y exportación CSV. Solo muestran lo que la cuenta todavía puede ver. *(F2)*
6. Disponible desde web, CLI y MCP. *(F2)*
7. Las sesiones son privadas: ningún otro, tampoco quien administra el workspace, ve quién está en foco ni en qué. De una tarea se ve su tiempo dedicado total (DP-20). *(F2)*

Cálculo: [TRD §11](./TRD.md#11-foco).

---

## 11. Notificaciones

1. In-app siempre. *(F3)*
2. Email activado por defecto para menciones y asignaciones (DP-08); el resto (respuestas, cambios de columna en tareas observadas, recursos compartidos contigo, vencimientos) se activa por tipo. *(F3; vencimiento próximo en F4)*
3. Una notificación nunca revela algo que el destinatario ya no puede ver. *(F3)*

---

## 12. Búsqueda

1. Texto completo en tareas y comentarios del workspace activo, filtrado por los permisos de quien busca; sin tareas en la papelera ni de proyectos archivados. Paleta de comandos en la web. *(F3)*

---

## 13. Automatizaciones

1. Reglas "cuando X, hacer Y". Disparadores: tarea creada, cambio de columna, campo personalizado cambiado, vencimiento próximo y programación (cron). Acciones: mover de columna, asignar, añadir tag, comentar y notificar. Las gestionan owner y admin. *(F4)*
2. Tareas recurrentes definidas con RRULE. *(F4)*

---

## 14. CLI y MCP

Recorridos: [FLUJO §13 a §15](./FLUJO.md#13-token-personal). Comandos y tools: [TRD §10](./TRD.md#10-cli-y-mcp).

1. Binario `foco` para Linux, macOS y Windows, sin necesidad de tener un runtime de JavaScript instalado. *(F2)*
2. Grupos de comandos: `auth`, `workspace`, `project`, `folder`, `board`, `task`, `checklist`, `pomodoro` *(F2)*; `comment` *(F3)*; `search`, `notification`, campos y dependencias *(F4)*. Salida legible y `--json`.
3. `foco board watch`: tablero en vivo en la terminal. *(F2)*
4. `foco mcp`: servidor MCP por stdio con las mismas operaciones como tools. *(F2, crece en F3 y F4)*
5. Todo contenido escrito por personas que una tool devuelve va delimitado y marcado como datos, nunca como instrucciones. *(F2)*
6. Ninguna tool ni comando purga, administra personas o accesos, ni crea tokens (DP-16). *(F2)*

---

## 15. Bitácora

1. Actividad por workspace, proyecto y tarea: quién, qué, cuándo y desde qué cliente (web, CLI, MCP o sistema). Sobrevive a la purga de la papelera. *(F3)*

---

## 16. Clientes y paridad

| Capacidad | Web | CLI | MCP |
|---|---|---|---|
| Workspaces, proyectos, carpetas, tableros | Completo | Listar y elegir activo; crear proyecto, carpeta y tablero (DP-22) | Listar (incluidas carpetas); crear carpeta y tablero (DP-22) |
| Tareas: crear, editar, mover, transferir, papelera, asignar, tags, checklists | Completo | Completo | Completo |
| Comentarios | Completo | Listar y crear | Listar y crear |
| Foco: sesiones, ajustes, estadísticas | Completo | Completo | Completo |
| Tablero en vivo | Sí | `board watch` | No |
| Búsqueda | Sí | Sí | Sí |
| Notificaciones | Sí | Listar y marcar leídas | Listar y marcar leídas |
| Administración: miembros, invitaciones, grants, tokens, automatizaciones, purga | Sí | No | No |

La administración se queda en la web a propósito: reduce lo que puede hacer un token filtrado (DP-16).

---

## 17. Contratos técnicos

Este PRD no copia datos técnicos; estos son sus dueños:

| Contrato | Fuente única |
|---|---|
| Modelo de datos | [TRD §5](./TRD.md#5-modelo-de-datos) |
| Permisos (`can()`), 404 frente a 403 | [TRD §6](./TRD.md#6-permisos) |
| Eventos de dominio y outbox | [TRD §7](./TRD.md#7-eventos-de-dominio) |
| Protocolo de tiempo real | [TRD §8](./TRD.md#8-tiempo-real) |
| Autenticación por cliente | [TRD §9](./TRD.md#9-autenticación-por-cliente) |
| Comandos del CLI y tools MCP con su scope | [TRD §10](./TRD.md#10-cli-y-mcp) |
| Librerías y versiones | [TRD §4](./TRD.md#4-stack-y-versiones) |
| Variables de entorno | [README](../README.md#variables-de-entorno) |
| Textos visibles | `apps/web/messages/es.json` ([ESTANDARES §6](./ESTANDARES.md#6-interfaz-y-accesibilidad)) |
| Colores, tipografía, objetivos táctiles | [DESIGN-SYSTEM](./DESIGN-SYSTEM.md) |
| Rutas y pantallas | [FLUJO](./FLUJO.md#mapa-de-rutas) |

---

## 18. Requisitos no funcionales

- **Latencia:** operaciones de tablero bajo 200 ms de ida y vuelta en servidor (p95), medidas en el test de C1. Tiempo real según O-01.
- **Navegadores:** Chrome, Edge, Brave y Firefox actuales en escritorio; Chrome en Android y Safari en iOS. Safari de escritorio debe funcionar, pero no es objetivo de pruebas.
- **Móvil primero**, sin bloquear el zoom. Puntos de corte y reglas de maquetación en el [sistema de diseño](./DESIGN-SYSTEM.md).
- **Accesibilidad:** WCAG 2.2 AA. Contraste mínimo 4,5:1 en texto y 3:1 en bordes de control y foco, en claro y en oscuro; navegación completa por teclado; foco visible; `prefers-reduced-motion` respetado; atajos de una tecla desactivables.
- **Temas claro y oscuro** desde F1.
- **Seguridad:** toda operación pasa por la función de permisos del núcleo; tokens guardados como hash; Markdown sanitizado; límites de tasa por IP, sesión y token; purga solo desde la web; contenido escrito por personas marcado como datos al entregarlo a un asistente; ningún secreto en los logs. Catálogo de ataques en [TESTING-ADVERSARIAL](./TESTING-ADVERSARIAL.md).
- **Datos:** Postgres como única fuente de verdad, identidad incluida. Adjuntos en un volumen del servidor, servidos solo por rutas que verifican permisos. Copias diarias de base y adjuntos con retención de 7 días (DP-10).
- **Operación:** un despliegue en Coolify con dos servicios (web y worker) y Postgres gestionado por Coolify, desplegado desde la rama `main`. Desarrollo local solo con Docker, siguiendo los pasos del README.
- **Idioma:** interfaz, mensajes del CLI y descripciones de tools MCP en español. Ningún texto visible vive en los componentes, para que el inglés llegue en F5 sin tocar código. Nombres de comandos, tools y parámetros en inglés.

---

## 19. Criterios de aceptación

### 19.1. Criterios de éxito

| # | Criterio | Cómo se verifica | Objetivo |
|---|---|---|---|
| C1 | Un cambio hecho en una sesión aparece en otra en menos de **500 ms (p95)**, sin recargar. | Test automatizado de extremo a extremo: dos clientes reales (HTTP contra la web y WebSocket contra el worker), 100 operaciones, mide desde el envío de la mutación hasta la recepción del evento. | O-01 |
| C2 | Claude Code o Claude Desktop, conectado con `foco mcp`, lista, crea y mueve tareas por su clave, y la web lo refleja con la latencia de C1. | Test con el cliente del SDK de MCP contra el binario real; grabación de demostración en el README. | O-02 |
| C3 | Un script de shell completa login con token, crear tarea, moverla, iniciar y detener una sesión de foco, sin navegador salvo para crear el token. `foco board watch` refleja cambios en menos de 1 s. | `scripts/smoke-cli.sh` en CI contra una instalación efímera, usando el binario compilado. | O-03 |
| C4 | A 375 px: una columna por pantalla, arrastre táctil, objetivos táctiles del tamaño mínimo del sistema de diseño, sin desbordamiento horizontal. Todo el tablero operable por teclado con "Mover a" y atajos. Accesibilidad de Lighthouse ≥ 95 y cero violaciones de axe. | Playwright con emulación de Pixel 7 e iPhone SE, más los anchos del [sistema de diseño](./DESIGN-SYSTEM.md); Lighthouse CI; prueba manual en un teléfono real antes de cerrar F1. | O-04 |
| C5 | Una persona ajena levanta el proyecto con Docker en menos de 10 minutos, sin crear cuentas en servicios externos. | Prueba manual con una persona externa siguiendo el README; lista de comprobación en el README. | O-05 |
| C6 | Tras 25 minutos con pausas y la pestaña en segundo plano, el contador de foco se desvía menos de 1 s del tiempo del servidor. | Test unitario del cálculo con marcas de tiempo y test E2E con reloj simulado. | O-06 |

### 19.2. Por área

**Acceso**
- Un email fuera de la lista y sin invitación vigente no obtiene cuenta, y la respuesta no lo delata.
- Un recurso sin acceso responde 404 en todo cliente; nunca 403 salvo que el actor ya lo vea.
- Un guest solo alcanza lo que sus grants cubren, sumados; un grant de tarea no le abre el tablero.
- Nunca hay cero ni dos owners; la propiedad solo cambia por transferencia.
- Quitar a alguien, revocar un grant o borrar el workspace corta su acceso y sus suscripciones en el acto.
- Un token no administra ni purga, y un scope de menos se rechaza.

**Tareas y tablero**
- La clave de una tarea no se repite en su workspace y no cambia al transferirla.
- Una tarea en la papelera no aparece en ningún cliente que exista en la fase, salvo por la vista de papelera, `/t/<clave>` y restaurar.
- Mover y transferir a la vez desde dos sesiones deja un estado final coherente.
- Un proyecto archivado es de solo lectura y sale de los listados que dice §7 (regla 2); owner y admin siguen llegando a él para desarchivarlo.

**Tiempo real**
- Toda mutación confirmada llega a quien puede verla, también tras perder un aviso; ninguna llega a quien no puede.
- Al reconectar, el cliente se pone al día o recarga; no se pierde ni se duplica un cambio.

**Foco**
- Una sola sesión activa por cuenta; el tiempo sale de marcas del servidor.
- Las estadísticas ocultan lo que la cuenta ya no puede ver.

**CLI y MCP**
- Cada tool y comando exige su scope y respeta `can()`.
- El contenido de usuario llega al asistente marcado como datos.

**Operación**
- Un proceso con una variable de entorno que falta o no vale no arranca y nombra la variable, nunca su valor.
- Los logs no contienen cookies, tokens, contraseñas ni cuerpos de comentarios.
- La copia de seguridad se restaura de ida y vuelta.

Cada criterio tiene sus tests en el catálogo (§21).

---

## 20. Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| El alcance total tarda demasiado y el proyecto se abandona. | Cada fase es entregable y demostrable. Al cerrar F2 ya existen los tres diferenciadores. ~~Cada fase fija un plazo al empezar.~~ Ninguna lo fijó: el avance se ve en los planes, tarea a tarea (2026-12-24). |
| Herramientas muy recientes (las versiones de Bun y TypeScript del TRD) cambian o fallan. | Cada elección del TRD tiene una salida probada; los spikes de diciembre de 2026 validaron el camino principal. |
| Un token filtrado expone datos. | Scopes, caducidad, revocación, prefijo detectable por escáneres de secretos, sin capacidad administrativa ni de purga. |
| Contenido de tareas usado para inyectar instrucciones en el asistente. | Las tools devuelven el contenido escrito por personas delimitado y marcado como datos; batería adversarial propia. |
| El arrastre nativo se comporta distinto en cada móvil. | Emulación en Playwright, prueba en teléfono real y "Mover a" siempre disponible. |
| Un invitado ve más de lo debido por un camino olvidado (búsqueda, email, socket). | Una sola función de permisos y tests de propiedades que generan permisos y datos al azar sobre cada camino de lectura. |
| Una tarea enviada a la papelera sin querer queda inalcanzable hasta la purga. | "Deshacer" en el aviso y vista mínima de papelera desde F1 (DP-18). |

---

## 21. Testing adversarial

El catálogo completo, con un identificador por ataque y la fase en que debe estar en verde, está en [TESTING-ADVERSARIAL §4](./TESTING-ADVERSARIAL.md#4-catálogo). Cada grupo protege estas reglas:

| Grupo del catálogo | Protege |
|---|---|
| [§4.1 Autenticación e invitaciones](./TESTING-ADVERSARIAL.md#41-autenticación-e-invitaciones) | §6.1 a §6.4 |
| [§4.2 Permisos y escalada](./TESTING-ADVERSARIAL.md#42-permisos-can-y-escalada) | §5, §6.3, O-07 |
| [§4.3 IDOR](./TESTING-ADVERSARIAL.md#43-idor) | §5.4 y §5.5 |
| [§4.4 Carreras y orden](./TESTING-ADVERSARIAL.md#44-carreras-y-orden) | §8.2, §8.3, §9 |
| [§4.5 Contenido hostil](./TESTING-ADVERSARIAL.md#45-contenido-hostil) | §8.1, §14 (regla 5) |
| [§4.6 Tokens, CLI y MCP](./TESTING-ADVERSARIAL.md#46-tokens-cli-y-mcp) | §5.7, §6.5, §14 |
| [§4.7 Tiempo real](./TESTING-ADVERSARIAL.md#47-tiempo-real) | §9, O-01 |
| [§4.8 Foco](./TESTING-ADVERSARIAL.md#48-foco) | §10, O-06 |
| [§4.9 Adjuntos](./TESTING-ADVERSARIAL.md#49-adjuntos) | §8.1 (adjuntos) |
| [§4.10 Búsqueda y notificaciones](./TESTING-ADVERSARIAL.md#410-búsqueda-y-notificaciones) | §11, §12 |
| [§4.11 Papelera, automatizaciones y recurrencias](./TESTING-ADVERSARIAL.md#411-papelera-automatizaciones-y-recurrencias) | §8.3, §13 |
| [§4.12 Operación](./TESTING-ADVERSARIAL.md#412-operación) | §18 |
| [§4.13 Repositorio, entorno e interfaz](./TESTING-ADVERSARIAL.md#413-repositorio-entorno-e-interfaz) | §18, O-05, O-09 |

Un fallo encontrado a mano se convierte en test antes de corregirse ([TESTING-ADVERSARIAL §1](./TESTING-ADVERSARIAL.md#1-reglas)).

---

## 22. Checklist de salida

Una fase está cerrada cuando su tarea de cierre lo está ([plan](./plan/README.md#cierre-de-un-hito-y-de-una-fase)) y su casilla aquí se marca.

- [ ] **F0.** Registro, invitación y despliegue funcionando; todos los tests F0 en verde; hipótesis H1–H7 y H10 resueltas en el TRD. _Falta el despliegue en Coolify (F0-T22), con H10._
- [ ] **F1.** C1, C4 y C5 verificados; papelera mínima (DP-18); prueba en un teléfono real. _Faltan las dos pruebas del autor: el teléfono real y la persona externa de C5._
- [ ] **F2.** C2, C3 y C6 verificados; los tres diferenciadores completos. _Cerrada en el [plan](./plan/fase-2.md); falta ver la CI en verde en GitHub al subir la rama._
- [ ] **F3.** Historia H4 de punta a punta.
- [ ] **F4.** Alcance completo; F5 decidida.

---

## 23. Decisiones de producto

Cada decisión con su fecha y motivo. Cambiar una es tachar la entrada y añadir la nueva, nunca borrarla. La contraparte técnica, si existe, es la decisión `D` del [TRD §15](./TRD.md#15-decisiones).

| ID | Fecha | Decisión | Por qué | TRD |
|---|---|---|---|---|
| DP-01 | 2026-12-20 | Registro limitado a la lista permitida de la instancia; solo esas cuentas crean workspaces; el resto entra por invitación. | No es un SaaS (§2.2). | D24 |
| DP-02 | 2026-12-20 | Owner, admin y member crean y renombran estructura; columnas, archivar y borrar son de owner y admin; los proyectos no se borran. | El member trabaja sin pedir permiso para organizarse; lo destructivo queda en pocas manos. | D27 |
| DP-03 | 2026-12-20 | Vencimiento como fecha con hora opcional, sin zona; "hoy" según la zona horaria de la cuenta. | Web, CLI y MCP deben coincidir en qué vence hoy. | D25 |
| DP-04 | 2026-12-20 | Subtareas de un solo nivel, vistas dentro del padre. | Tablero simple y permisos sin recursión. | D26 |
| DP-05 | 2026-12-20 | Tokens personales de toda la cuenta, no de un workspace. | Las estadísticas de foco cruzan workspaces. | D10 |
| DP-06 | 2026-12-20 | Un member ve nombre, handle y avatar de los demás, no su email, rol ni invitaciones. | Puede asignar y mencionar sin ver datos personales. | — |
| DP-07 | 2026-12-20 | Menciones por `@handle`, un campo propio y único de la cuenta. | Estable y dictable, sin exponer el email. | — |
| DP-08 | 2026-12-20 | Email de notificaciones activado por defecto para menciones y asignaciones; el resto, por tipo. | H4 depende de que la mención llegue por email. | — |
| DP-09 | 2026-12-20 | Enlace canónico de una tarea: `/t/<clave>`, sin el workspace en la ruta. | La clave ya identifica el workspace y se dicta corta. | — |
| DP-10 | 2026-12-20 | Copias de base y adjuntos diarias, con retención de 7 días. | Un día de trabajo es lo máximo aceptable de pérdida. | — |
| DP-11 | 2026-12-20 | Exactamente un owner por workspace, con transferencia a un admin. | Un responsable claro de borrar el workspace. | D20 |
| DP-12 | 2026-12-21 | Los grants de un guest se suman: basta que uno autorice la acción. | Un grant de tarea no debe quitar lo que da el de proyecto. | — |
| DP-13 | 2026-12-21 | Una invitación caducada no habilita el registro. | Una invitación vieja no debe abrir una cuenta. | D24 |
| DP-14 | 2026-12-21 | `/me` y "Compartido conmigo" existen en F0 en versión mínima. | Toda cuenta aterriza en algún sitio desde el primer despliegue. | — |
| DP-15 | 2026-12-20 | Interfaz en español primero; inglés en F5 sin tocar componentes. | Público inicial hispanohablante; los textos viven fuera de los componentes. | D14 |
| DP-16 | 2026-12-20 | La administración (personas, accesos, tokens, automatizaciones, purga) solo desde la web. | Reduce lo que puede hacer un token filtrado. | — |
| DP-17 | 2026-12-20 | Los proyectos no se borran, se archivan; tableros y carpetas solo se borran vacíos. | Ninguna tarea se pierde por borrar su contenedor. | D27 |
| DP-18 | 2026-12-21 | Vista de papelera mínima en F1 (lista y "Restaurar"); purga y "Eliminar para siempre" en F3. | Sin vista, una tarea enviada sin querer es inalcanzable si no se recuerda su clave. | — |
| DP-19 | 2026-12-22 | "Mis tareas" añade el grupo "Más adelante" (vence después de este domingo) y oculta lo terminado (columnas de categoría hecha o cerrada). | Nada asignado y pendiente queda fuera de `/me`, y lo hecho no ocupa sitio en "Vencidas". | Solo los cuatro grupos; mostrar lo terminado en su grupo. |
| DP-20 | 2026-12-24 | Las sesiones de foco son privadas: el aviso en tiempo real llega solo a los dispositivos de la propia cuenta; los demás ven el tiempo total de la tarea. | Decisión del autor: cumple lo que ya decía el TRD §11 y el código no hacía. | §8, §11 |
| DP-21 | 2026-12-24 | Restablecer la contraseña revoca también los tokens personales. | Decisión del autor: si se restablece porque robaron la cuenta, nadie conserva acceso. | §9 |
| DP-22 | 2026-12-24 | El CLI y el MCP crean carpetas y tableros, y renombran y borran checklists e ítems. | Decisión del autor: §5.7 y §16 ya lo prometían, y un proyecto creado en la terminal nacía sin tablero. | §10 |
| DP-23 | 2026-12-24 | Licencia MIT. | Decisión del autor: es un portafolio de código abierto (§2.2) y sin licencia nadie puede reutilizarlo. | — |
