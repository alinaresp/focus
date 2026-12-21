# PRD — Foco

> **Estado:** especificación. No hay código todavía. Revisión 1, 2026-12-20, escrita desde cero a partir de la documentación anterior, que solo sirvió de referencia.
>
> Este documento dice **qué** se construye y **para quién**. El **cómo** está en el [TRD](./TRD.md), los términos en el [glosario](../CONTEXT.md) y los recorridos pantalla a pantalla en [FLUJO](./FLUJO.md).

## 1. Qué es

Foco es un gestor de proyectos y tareas con tres diferenciadores:

1. **Kanban en tiempo real.** El tablero se actualiza en vivo entre sesiones, sin recargar.
2. **Pomodoro ligado a tareas.** Las sesiones de foco se asocian a una tarea, siguen un ciclo configurable y producen el tiempo dedicado y estadísticas exportables.
3. **Operable desde la terminal y por asistentes de IA.** Un binario `foco` (CLI) y su servidor MCP hacen lo mismo que la web, con las mismas reglas de permisos, usando claves de tarea dictables como `FOC-42`.

Todo lo demás (workspaces con invitados, carpetas, comentarios, campos personalizados, automatizaciones, búsqueda, bitácora) existe para que esos tres diferenciadores funcionen sobre un producto completo y creíble.

## 2. Para quién

- **Autor y quien más lo usa:** Angel, que lo usa a diario desde el celular, el escritorio, la terminal y Claude.
- **Invitados puntuales:** un cliente que revisa un proyecto o alguien que ayuda en una tarea concreta.
- **Lectores del repositorio:** reclutadores y desarrolladores que evalúan criterio de arquitectura, calidad y capacidad de terminar un producto. Es un proyecto de portafolio de código abierto.

No es un SaaS: no hay registro abierto al público, ni planes de pago, ni múltiples clientes de pago.

## 3. Objetivos, no objetivos y anti-objetivos

**Objetivos**
- Un producto usable a diario desde web (escritorio y móvil, Android e iPhone), terminal y asistente de IA.
- Una arquitectura que se pueda leer: núcleo de dominio compartido, eventos como columna vertebral y permisos verificados en un solo lugar.
- Cumplir los criterios de éxito de la sección 9 de forma verificable y automatizada siempre que se pueda.

**No objetivos**
- Escala multi-cliente pública, facturación o planes.
- Paridad total con ClickUp. Se implementa la profundidad necesaria para que el producto sea coherente, no exhaustivo.
- Funcionamiento offline o PWA instalable (fase 5).

**Anti-objetivos** (fracasos aunque "funcione")
- Que un invitado vea algo que no se le compartió, por cualquier cliente (web, CLI, MCP, WebSocket, email, búsqueda).
- Que el contador de foco mienta: se desvía, cuenta en segundo plano de forma distinta o depende del reloj del cliente.
- Que un asistente de IA ejecute instrucciones escritas dentro de una tarea o comentario.
- Que la documentación afirme algo que el código no hace.

## 4. Historias de usuario

Toda feature debe servir al menos a una historia. Si no sirve a ninguna, es candidata a recortarse.

**H1. Mañana de trabajo desde el celular.**
Angel abre Foco en el teléfono mientras desayuna. Aterriza en "Mis tareas": lo vencido, lo de hoy y lo de la semana. Entra al tablero del proyecto activo, ve una columna por pantalla, desliza a "En progreso" y arrastra una tarea a "Hecho" con el pulgar, o usa "Mover a". Todo responde al tacto sin zoom ni scroll horizontal accidental.

**H2. Sesión de foco desde la terminal.**
En el escritorio, Angel escribe `foco task list --mine --due today`, elige una tarea y corre `foco pomodoro start --task FOC-42 --wait`. Veinticinco minutos después la terminal suena y aparece una notificación del sistema; la sesión queda en la tarea y en las estadísticas, y Foco propone el descanso. En otra pestaña, `foco board watch` muestra el tablero moviéndose cuando un invitado cambia algo.

**H3. Claude opera el tablero.**
Angel le pide a Claude Code: "revisa qué vence esta semana, mueve a 'Review' lo que ya está en PR, marca la checklist de despliegue de FOC-42 y empieza una sesión de foco para la más urgente". Claude usa las tools MCP de Foco; los cambios aparecen de inmediato en la web abierta en el otro monitor y la bitácora registra que los hizo Claude con el token de Angel.

**H4. Un cliente revisa un proyecto.**
Angel invita por email a un cliente a ver y comentar solo el proyecto "Sitio web". El cliente crea su cuenta desde la invitación, ve ese proyecto en "Compartido conmigo" y nada más, comenta en una tarea mencionando a `@angel`, y Angel recibe la notificación in-app y por email.

## 5. Funcionalidades por área

Cada funcionalidad indica su fase (sección 8).

### Cuentas, workspaces y acceso
- Registro con email y contraseña, verificación de email obligatoria, handle único y zona horaria. Solo los emails de la lista permitida de la instancia se registran sin invitación y crean workspaces; el resto entra únicamente por invitación. *(F0)*
- Varios workspaces por cuenta; cada uno con su clave de 2 a 5 letras. Selector de workspace activo. Borrar un workspace (solo el owner, confirmando con su clave). *(F0)*
- Roles `owner`, `admin`, `member`, `guest`. Exactamente un owner, con transferencia de propiedad a un admin. *(F0)*
- Invitar por email a nivel workspace con un rol; cancelar invitaciones pendientes. *(F0)*
- Quitar miembros y cambiar roles. *(F0)*
- Invitar a un proyecto o a una tarea concreta como guest con un nivel `view`, `comment` o `edit`; revocar grants. *(F3)*
- Sección "Compartido conmigo" para guests. *(F3)*
- Tokens personales para CLI y MCP: de toda la cuenta, con scopes `read`, `write` y `pomodoro`, caducidad opcional y revocación desde la web. *(F2)*

### Proyectos, carpetas y tableros
- Proyectos con varios tableros; carpetas opcionales para agruparlos. Owner, admin y member crean y renombran proyectos, carpetas, tableros y tags. *(F1)*
- Archivar y desarchivar proyectos (owner y admin): un proyecto archivado queda de solo lectura y sale de "Mis tareas", de la búsqueda y de los listados del CLI y del MCP. Los proyectos no se borran; los tableros y las carpetas solo se borran vacíos. *(F1)*
- Columnas configurables por tablero, cada una con su categoría. *(F1)*
- Vistas de tablero (Kanban) y de lista con filtros y orden compartibles por URL. *(F1)*
- "Mis tareas" (`/me`): asignadas a mí en Vencidas, Hoy, Esta semana y Sin fecha. Es la pantalla de inicio en móvil. *(F1)* Más "Foco de hoy" *(F2)* y "Observadas con actividad reciente" *(F3)*.
- Vistas de calendario y gantt. *(F4)*

### Tareas
- Clave pública `FOC-42`, correlativa por workspace, en URLs (`/t/FOC-42`), CLI y MCP. *(F1)*
- Título, descripción en Markdown con vista previa, prioridad, fecha de inicio y vencimiento (fecha con hora opcional), estimación. *(F1)*
- Subtareas de un solo nivel, que se ven dentro de la tarea padre (no como tarjetas propias del tablero), varios asignados, tags y checklists. *(F1)*
- Mover entre columnas con arrastre (ratón y táctil), con el menú "Mover a" y con atajos de teclado. *(F1)*
- Transferir a otro tablero o proyecto del mismo workspace conservando clave, subtareas, asignados, tags, checklists y comentarios. *(F1)*
- Papelera: enviar y restaurar *(F1)*; vista de papelera, purga automática a los 30 días y purga manual *(F3)*.
- Tiempo dedicado junto a la estimación, calculado desde las sesiones de foco. *(F2)*
- Observadores. *(F3)*
- Comentarios en Markdown con menciones por `@handle`, respuestas en hilo y adjuntos. *(F3)*
- Campos personalizados: texto, número, fecha, casilla y lista desplegable. *(F4)*
- Dependencias: `blocks`, `blocked_by`, `relates_to`, `duplicates`. *(F4)*

### Tiempo real
- El tablero refleja en vivo movimientos, transferencias, altas, cambios de campos, checklists y comentarios. *(F1, comentarios en F3)*
- Presencia: quién está viendo un tablero o una tarea. *(F1)*
- Reconexión automática con puesta al día; si el hueco es grande, recarga controlada de los datos. *(F1)*

### Foco
- Ajustes por cuenta: minutos de foco, descanso corto, descanso largo, cada cuántos focos el largo, inicio automático y sonido. Valores iniciales 25/5/15/4. *(F2)*
- Sesiones de foco, opcionalmente ligadas a una tarea, y descansos, con duración ajustable. Una sola sesión activa por cuenta. "Detener" termina la sesión y cuenta los minutos reales; "Descartar" la anula sin contar. *(F2)*
- Pausar y reanudar con tiempo calculado desde marcas del servidor. *(F2)*
- Aviso al terminar: sonido y notificación del navegador si la pestaña está abierta; campana y notificación del sistema en el CLI. *(F2)*
- Estadísticas por cuenta en todos sus workspaces, con filtros por workspace, tarea y rango de fechas; exportación CSV. *(F2)*
- Disponible desde web, CLI y MCP. *(F2)*

### Notificaciones
- In-app siempre. *(F3)*
- Email: activado por defecto para menciones y asignaciones; el resto (respuestas, cambios de columna en tareas observadas, recursos compartidos contigo, vencimientos) se activa por tipo. *(F3; vencimiento próximo en F4)*
- Los emails de cuenta (verificación, invitación, transferencia de propiedad) no son notificaciones: se envían siempre. *(F0)*

### Búsqueda
- Búsqueda de texto completo en tareas y comentarios del workspace activo, filtrada por los permisos de quien busca. Paleta de comandos en la web. *(F3)*

### Automatizaciones
- Reglas "cuando X, hacer Y". Disparadores: tarea creada, cambio de columna, campo personalizado cambiado, vencimiento próximo y programación (cron). Acciones: mover de columna, asignar, añadir tag, comentar y notificar. *(F4)*
- Tareas recurrentes definidas con RRULE. *(F4)*

### CLI y MCP
- Binario `foco` para Linux, macOS y Windows, sin necesidad de tener un runtime de JavaScript instalado. *(F2)*
- Grupos de comandos: `auth`, `workspace`, `project`, `folder`, `board`, `task`, `checklist`, `pomodoro` *(F2)*; `comment` *(F3)*; `search`, `notification`, campos y dependencias *(F4)*. Salida legible y `--json`.
- `foco board watch`: tablero en vivo en la terminal. *(F2)*
- `foco mcp`: servidor MCP por stdio con las mismas operaciones como tools. *(F2, crece en F3 y F4)*

### Bitácora
- Actividad por workspace, proyecto y tarea: quién, qué, cuándo y desde qué cliente. Sobrevive a la purga de la papelera. *(F3)*

## 6. Modelo de acceso

Dos mecanismos y una sola función de verificación, compartida por web, worker, CLI y MCP.

**Membresía** (cuenta ↔ workspace, un rol):

| Rol | Puede |
|---|---|
| `owner` | Todo, incluido borrar el workspace y transferir la propiedad. Exactamente uno. |
| `admin` | Todo salvo borrar el workspace o transferir la propiedad: miembros, invitaciones, grants, archivar proyectos, columnas, borrar tableros y carpetas vacíos, automatizaciones, purga manual. |
| `member` | Ver y editar todos los proyectos del workspace; crear y renombrar proyectos, carpetas, tableros y tags. Ve nombre, handle y avatar de los demás para asignar y mencionar, pero no sus emails, roles ni invitaciones. No gestiona personas ni configuración. |
| `guest` | Nada por defecto. Solo lo que le concede un grant. |

**Grant** (guest ↔ recurso ↔ nivel):

| Nivel | Permite |
|---|---|
| `view` | Ver el recurso y lo que contiene. |
| `comment` | Lo anterior, más comentar, adjuntar y ser mencionado. |
| `edit` | Lo anterior, más crear tareas y subtareas (si el grant es de proyecto), mover, cambiar campos y asignados, y enviar a la papelera; transferir solo entre tableros del mismo proyecto compartido. Nunca crea proyectos, carpetas ni tableros, ni gestiona columnas, ajustes o accesos. |

**Alcance de un grant.** Sobre un proyecto cubre sus carpetas, tableros y tareas. Sobre una tarea cubre sus subtareas, checklists, comentarios y adjuntos, pero **no** su tablero: el guest llega por `/t/FOC-42` y la ve a pantalla completa.

**Verificación.** Se busca la membresía en el workspace del recurso. Con `owner`, `admin` o `member` se responde por rol. Con `guest` se reúnen los grants que le aplican: sobre la tarea, sobre su tarea padre y sobre su proyecto; la acción se permite si **cualquiera** de ellos la autoriza (un grant `view` sobre la tarea no quita el `edit` del proyecto). Sin membresía o sin grant: no existe para esa cuenta (404, nunca 403, para no revelar que existe).

**Workspace del recurso y workspace activo.** Una operación sobre un recurso existente (abrir `/t/OTR-5`, mover `OTR-5` desde el CLI) se verifica siempre en el workspace de ese recurso, que la clave identifica; si la cuenta tiene acceso, funciona aunque su workspace activo sea otro, y en la web el workspace activo cambia al del recurso. El workspace activo solo decide dónde se crea algo y qué abarcan los listados, "Mis tareas" y la búsqueda. "Compartido conmigo" reúne los grants de todos los workspaces.

**Invitar a un proyecto o tarea** es una invitación con rol `guest` y el grant adjunto. Al aceptar se crean la membresía (si no existía) y el grant, que se suma a los que ya tuviera. Si la persona ya es guest de ese workspace, el grant se crea directamente sin invitación; si es owner, admin o member, ya ve el recurso y no hace falta grant. El TRD explica cómo se garantiza que no quede una mitad sin la otra.

**Tokens personales.** Valen para toda la cuenta y actúan sobre el workspace activo de cada petición. Heredan los permisos de la cuenta en ese workspace y los restringen con scopes (`read`, `write`, `pomodoro`). Ningún token administra: no invita, no gestiona miembros ni grants, no crea tokens, no archiva ni borra estructura y no purga. Sí crea proyectos, carpetas y tableros con el scope `write`, igual que un member.

## 7. Clientes y paridad

| Capacidad | Web | CLI | MCP |
|---|---|---|---|
| Workspaces, proyectos, carpetas, tableros | Completo | Listar y elegir activo; crear proyecto | Listar (incluidas carpetas) |
| Tareas: crear, editar, mover, transferir, papelera, asignar, tags, checklists | Completo | Completo | Completo |
| Comentarios | Completo | Listar y crear | Listar y crear |
| Foco: sesiones, ajustes, estadísticas | Completo | Completo | Completo |
| Tablero en vivo | Sí | `board watch` | No |
| Búsqueda | Sí | Sí | Sí |
| Notificaciones | Sí | Listar y marcar leídas | Listar y marcar leídas |
| Administración: miembros, invitaciones, grants, tokens, automatizaciones, purga | Sí | No | No |

La administración se queda en la web a propósito: reduce lo que puede hacer un token filtrado.

## 8. Fases de entrega

Se trabaja una fase a la vez y no se empieza la siguiente sin cumplir los criterios de salida de la actual.

| Fase | Contenido | Cierra |
|---|---|---|
| **F0. Fundaciones** | Monorepo, contenedores de desarrollo y producción, web y worker, Better Auth con verificación de email, workspaces con clave, roles, invitaciones, transferencia de propiedad, borrar workspace, registro limitado a la lista permitida, función de permisos con grants (tabla, verificación e invitación con grant en el núcleo, sin interfaz para compartir), eventos de dominio con tiempo real básico, despliegue en Coolify, CI. | Registro, invitación y despliegue funcionando. |
| **F1. Tareas y Kanban en tiempo real** | Proyectos, carpetas, tableros, columnas, tareas con clave, subtareas, asignados, tags, checklists, mover y transferir, papelera (enviar y restaurar). Vistas tablero, lista y "Mis tareas". Arrastre, "Mover a" y atajos. Suscripciones, presencia y reconexión. Móvil primero. | Criterios 1, 4 y 5. |
| **F2. Foco, CLI y MCP** | Ajustes y ciclo de foco, sesiones con pausa, avisos, estadísticas y CSV, tiempo dedicado. Tokens personales. Binario `foco` con `board watch` y `pomodoro start --wait`. `foco mcp`. | Criterios 2, 3 y 6. Los tres diferenciadores completos. |
| **F3. Colaboración** | Comentarios, menciones, hilos, adjuntos, observadores, notificaciones in-app y email, grants a proyecto y tarea con "Compartido conmigo", vista y purga de papelera, búsqueda, bitácora. Comandos y tools de comentarios. | Historia H4. |
| **F4. Profundidad** | Campos personalizados, dependencias, automatizaciones, recurrencias, calendario y gantt, avisos de vencimiento. Comandos y tools de búsqueda, notificaciones, campos y dependencias. | Alcance completo. |
| **F5. Futuro** | Interfaz en inglés, PWA y push, MCP remoto con OAuth, login del CLI por código de dispositivo, proyectos privados, grants por carpeta, almacenamiento de adjuntos compatible con S3. | Se decide al cerrar F4. |

## 9. Criterios de éxito

| # | Criterio | Cómo se verifica |
|---|---|---|
| 1 | Un cambio hecho en una sesión aparece en otra en menos de **500 ms (p95)**, sin recargar. | Test automatizado de extremo a extremo: dos clientes reales (HTTP contra la web y WebSocket contra el worker), 100 operaciones, mide desde el envío de la mutación hasta la recepción del evento. |
| 2 | Claude Code o Claude Desktop, conectado con `foco mcp`, lista, crea y mueve tareas por su clave, y la web lo refleja con la latencia del criterio 1. | Test con el cliente del SDK de MCP contra el binario real; grabación de demostración en el README. |
| 3 | Un script de shell completa login con token, crear tarea, moverla, iniciar y detener una sesión de foco, sin navegador salvo para crear el token. `foco board watch` refleja cambios en menos de 1 s. | `scripts/smoke-cli.sh` en CI contra una instalación efímera, usando el binario compilado. |
| 4 | A 375 px: una columna por pantalla, arrastre táctil, objetivos táctiles del tamaño mínimo del sistema de diseño, sin desbordamiento horizontal. Todo el tablero operable por teclado con "Mover a" y atajos. Accesibilidad de Lighthouse ≥ 95 y cero violaciones de axe. | Playwright con emulación de Pixel 7 e iPhone SE, más los anchos del [sistema de diseño](./DESIGN-SYSTEM.md); Lighthouse CI; prueba manual en un teléfono real antes de cerrar F1. |
| 5 | Una persona ajena levanta el proyecto con Docker en menos de 10 minutos, sin crear cuentas en servicios externos. | Prueba manual con una persona externa siguiendo el README; lista de comprobación en el README. |
| 6 | Tras 25 minutos con pausas y la pestaña en segundo plano, el contador de foco se desvía menos de 1 s del tiempo del servidor. | Test unitario del cálculo con marcas de tiempo y test E2E con reloj simulado. |

## 10. Requisitos no funcionales

- **Latencia:** operaciones de tablero bajo 200 ms de ida y vuelta en servidor (p95), medidas en el test del criterio 1. Tiempo real según el criterio 1.
- **Navegadores:** Chrome, Edge, Brave y Firefox actuales en escritorio; Chrome en Android y Safari en iOS. Safari de escritorio debe funcionar, pero no es objetivo de pruebas.
- **Móvil primero**, sin bloquear el zoom. Puntos de corte y reglas de maquetación en el [sistema de diseño](./DESIGN-SYSTEM.md).
- **Accesibilidad:** WCAG 2.2 AA. Contraste mínimo 4,5:1 en texto y 3:1 en bordes de control y foco, en claro y en oscuro; navegación completa por teclado; foco visible; `prefers-reduced-motion` respetado; atajos de una tecla desactivables.
- **Temas claro y oscuro** desde F1.
- **Seguridad:** toda operación pasa por la función de permisos del núcleo; tokens guardados como hash; Markdown sanitizado; límites de tasa por IP, sesión y token; purga solo desde la web; contenido escrito por personas marcado como datos al entregarlo a un asistente. Catálogo de ataques en [TESTING-ADVERSARIAL](./TESTING-ADVERSARIAL.md).
- **Datos:** Postgres como única fuente de verdad, identidad incluida. Adjuntos en un volumen del servidor, servidos solo por rutas que verifican permisos. Copias diarias de base y adjuntos con retención de 7 días.
- **Operación:** un despliegue en Coolify con dos servicios (web y worker) y Postgres gestionado por Coolify. Despliegue automático desde GitHub. Desarrollo local solo con Docker, siguiendo los pasos del README.
- **Idioma:** interfaz, mensajes del CLI y descripciones de tools MCP en español. Ningún texto visible vive en los componentes, para que el inglés llegue en F5 sin tocar código. Nombres de comandos, tools y parámetros en inglés.

## 11. Fuera de alcance

- PWA instalable, offline y push del navegador (F5).
- Registro abierto al público y demo pública.
- Facturación y planes.
- Proyectos privados dentro de un workspace y grants por carpeta (F5; el modelo los admite).
- Editor de texto enriquecido: descripciones y comentarios son Markdown con vista previa.
- Registro de tiempo manual: el tiempo dedicado sale solo de las sesiones de foco.
- Transferir tareas entre workspaces.

## 12. Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| El alcance total tarda demasiado y el proyecto se abandona. | Cada fase es entregable y demostrable. Al cerrar F2 ya existen los tres diferenciadores. Cada fase fija un plazo al empezar. |
| Herramientas muy recientes (las versiones de Bun y TypeScript del TRD) cambian o fallan. | Cada elección del TRD tiene una salida probada; los spikes de diciembre de 2026 validaron el camino principal. |
| Un token filtrado expone datos. | Scopes, caducidad, revocación, prefijo detectable por escáneres de secretos, sin capacidad administrativa ni de purga. |
| Contenido de tareas usado para inyectar instrucciones en el asistente. | Las tools devuelven el contenido escrito por personas delimitado y marcado como datos; batería adversarial propia. |
| El arrastre nativo se comporta distinto en cada móvil. | Emulación en Playwright, prueba en teléfono real y "Mover a" siempre disponible. |
| Un invitado ve más de lo debido por un camino olvidado (búsqueda, email, socket). | Una sola función de permisos y tests de propiedades que generan permisos y datos al azar sobre cada camino de lectura. |
