# Flujos de usuario

> Recorridos de pantalla a pantalla. Cada flujo dice para qué fase y qué historia del [PRD](./PRD.md) sirve, tiene un diagrama y un boceto en texto de sus pantallas clave. Los términos son los del [glosario](../CONTEXT.md) y lo visual sigue el [sistema de diseño](./DESIGN-SYSTEM.md). Las pantallas dibujadas a 390 px están en el [lienzo de pantallas](https://claude.ai/artifact/PwNEDGTiPXFC1YzYbwkfrr) (A1–D4); este documento manda si discrepan.

## Mapa de rutas

| Ruta | Pantalla | Fase |
|---|---|---|
| `/registro`, `/entrar`, `/verificar`, `/recuperar` | Cuenta | F0 |
| `/invitacion/<id>` | Aceptar invitación | F0 |
| `/w/nuevo` | Crear workspace | F0 |
| `/w/<slug>/ajustes/{general,personas,propiedad}` | Ajustes del workspace | F0 |
| `/me`, `/me?w=<slug>` | Mis tareas (inicio), las del workspace activo o las del que diga la dirección; en F0, página vacía con el nombre del workspace y acceso a sus ajustes | F0 (contenido en F1) |
| `/w/<slug>/p/<proyecto>` | Proyecto: carpetas y tableros | F1 |
| `/w/<slug>/p/<proyecto>/b/<tablero>?vista=tablero\|lista\|calendario\|gantt` | Tablero y sus vistas | F1 (calendario y gantt en F4) |
| `/t/<clave>` | Tarea a pantalla completa (enlace canónico) | F1 |
| `/foco`, `/foco/estadisticas` | Foco | F2 |
| `/ajustes/{cuenta,foco,tokens,notificaciones,atajos}` | Ajustes de la cuenta | F0–F3 |
| `/compartido` | Compartido conmigo (guest); antes de F3, página vacía con «Aún no te han compartido nada» o la lista mínima de recursos | F0 (completa en F3) |
| `/notificaciones`, `/buscar` | Avisos y búsqueda | F3 |
| `/w/<slug>/papelera` | Papelera: lista y «Restaurar» en F1; «Eliminar para siempre» y purga en F3 ([PRD DP-18](./PRD.md#23-decisiones-de-producto)) | F1 (completa en F3) |
| `/w/<slug>/actividad` | Bitácora | F3 |
| `/w/<slug>/automatizaciones` | Automatizaciones | F4 |

**Regla de acceso de todas las rutas:** sin sesión → `/entrar?volver=<ruta>`. Con sesión pero sin acceso al recurso → la página 404 normal ("No encontramos esto"), idéntica a la de un recurso que no existe. Con acceso a un recurso de otro workspace (por ejemplo `/t/OTR-5` desde un email), se abre y el workspace activo cambia al suyo.

**Enlaces a Mis tareas:** los de un workspace (barra lateral, navegación inferior, sus ajustes) llevan `?w=<slug>`: abren las suyas y lo hacen el activo, también en otra pestaña o con la página a medio cargar. Uno que no es de los suyos se ignora.

**Páginas de la cuenta** (`/compartido`, `/foco`, `/ajustes/cuenta` y los demás ajustes propios): llevan el marco del workspace activo, también si allí se es guest; sin activo, el del inicio.

**Inicio tras entrar:** `/me` del workspace activo; si el activo no es uno de los suyos como persona del equipo, el primero de ellos por nombre, que pasa a ser el activo. Un guest sin membresía de otro tipo aterriza en `/compartido`. Sin ningún workspace → `/w/nuevo`; si no puede crearlo (cuenta invitada que aún no aceptó), a su invitación pendiente más reciente que se pueda aceptar (`/invitacion/<id>`), y si no le queda ninguna vigente, a `/compartido`. Confirmar el email lleva a este mismo inicio.

---

## F0 · Acceso

### 1. Registro y verificación

```mermaid
flowchart LR
  R[/registro/] --> L{¿Email en la lista permitida o con invitación pendiente?}
  L -->|no| N[Mismo mensaje neutro, no se crea nada]
  L -->|sí| A[Cuenta creada]
  A -->|nombre, handle, email, contraseña, zona horaria| B[Correo enviado]
  B -->|enlace del email| C{¿Enlace válido?}
  C -->|sí| D{¿Viene de una invitación?}
  C -->|caducado o usado| E[Reenviar enlace]
  E --> B
  D -->|sí| F[/invitacion/id/]
  D -->|no| G["Inicio tras entrar (/w/nuevo sin workspace)"]
```

```
┌ Crea tu cuenta ───────────────────────┐
│ Nombre        [Angel               ]  │
│ Handle        [@angel              ]  │  ← único; se sugiere desde el nombre
│ Email         [angel@ejemplo.com   ]  │
│ Contraseña    [••••••••••••        ]  │  ← mínimo 12 caracteres
│ [        Crear cuenta        ]        │
│ ¿Ya tienes cuenta? Entrar             │
│ ⓘ Sin verificar el email no puedes    │
│   crear workspaces ni aceptar         │
│   invitaciones.                       │
└───────────────────────────────────────┘
```

- **Confirmar el email:** el enlace del correo abre `/verificar?token=…` con el botón «Confirmar mi email»; la verificación ocurre al pulsarlo, no al abrir el enlace, para que un escáner de correo o una vista previa no la consuma (TRD D31).
- **Enlace en otro navegador:** si el enlace de verificación se abre en un navegador distinto del que hizo el registro, la cuenta queda verificada y entra, pero la contraseña elegida al registrarse deja de valer; para volver a entrar con contraseña se fija una nueva en «Recuperar contraseña» (TRD D31).
- **Recuperar contraseña** (`/recuperar`): se pide el email y siempre se muestra el mismo mensaje ("Si hay una cuenta con ese email, te hemos enviado un enlace"). El enlace lleva a `/recuperar?token=…`, sirve una sola vez y caduca a la hora; al fijar la contraseña nueva se cierran las demás sesiones, se revocan los tokens personales (la página lo avisa antes) y se entra. Si el email aún no está verificado, la contraseña cambia pero no se entra: entrar después pide verificarlo.
- Solo los emails de la lista permitida de la instancia (`FOCO_SIGNUP_EMAILS`) o con una invitación pendiente pueden registrarse; el resto recibe el mismo mensaje neutro que un registro correcto. Quien llega por invitación lo hace normalmente desde el flujo 4.
- La zona horaria se detecta del navegador y se puede cambiar en `/ajustes/cuenta`.
- **Ajustes de la cuenta** (`/ajustes/cuenta`): nombre, handle (con la misma validación en vivo) y zona horaria; el email se ve, pero no se cambia. Cambiar la contraseña pide la actual, cierra las demás sesiones y no toca los tokens personales, y la página dice las dos cosas. «Sesiones abiertas» muestra navegador, sistema y cuándo se abrió cada una, y «Cerrar las demás sesiones» las cierra de una vez. Lo que se escribe mientras se guarda sigue en su campo, sin darse por guardado.
- **Cerrar sesión:** en el menú de la cuenta (el avatar), en todas las pantallas del marco de la app y en `/compartido` sin workspace; en `/w/nuevo`, cuando es el primero. Lleva a `/entrar`.
- El handle se valida mientras se escribe ("Disponible" / "Ya está en uso"), con la forma que define el glosario.
- Mientras el email no está verificado, cualquier ruta lleva a `/verificar` con "Reenviar enlace" (máximo uno por minuto).
- Errores con mensaje neutro: un email ya registrado no se revela en el registro ("Si el email no tenía cuenta, te enviamos un enlace").

### 2. Crear workspace

Solo para cuentas cuyo email está en la lista permitida; para el resto, la opción no aparece y `/w/nuevo` responde 404.

```mermaid
flowchart LR
  A[/w/nuevo/] -->|nombre| B[Se sugiere la clave]
  B -->|acepta o edita| C{¿Clave libre y válida?}
  C -->|no| B
  C -->|sí| D[Workspace creado, activo]
  D --> E[Invitar personas]
  E -->|ahora o más tarde| F[/me vacío con «Crear proyecto»/]
```

```
┌ ← Nuevo workspace ────────────────────┐
│ Nombre          [Estudio Angel      ] │
│ Clave           [FOC]                 │  ← 2 a 5 letras; no se puede cambiar
│ Las tareas se verán como FOC-1, FOC-2 │
│ Dirección       foco.app/w/estudio-angel
│ [       Crear workspace       ]       │
└───────────────────────────────────────┘
```

### 3. Invitar al workspace

Solo owner y admin. Un member no ve esta pantalla.

```mermaid
flowchart LR
  A[Ajustes › Personas] --> B[Invitar]
  B -->|email + rol| C[Invitación pendiente]
  C -->|email enviado| D[La persona acepta: flujo 4]
  C -->|Cancelar invitación| E[Enlace inválido]
```

```
┌ × Invitar ────────────────────────────┐
│ Email    [cliente@sitioweb.com      ] │
│ Rol      (•) Miembro  ( ) Administrador│
│ PENDIENTES · 1                        │
│  laura@… · Miembro · hace 2 días      │
│                    [Cancelar invitación]
│ [      Enviar invitación      ]       │
└───────────────────────────────────────┘
```

- Invitar como guest a un proyecto o una tarea no se hace aquí, sino desde el propio recurso ("Compartir", flujo 17).

### 4. Aceptar invitación

```mermaid
flowchart TD
  A[Email: «Angel te invitó a Estudio Angel»] --> B[/invitacion/id/]
  B --> C{¿Hay sesión?}
  C -->|no, sin cuenta| D[Crear cuenta con el email fijado] --> V[Verificar email] --> E
  C -->|no, con cuenta| L[Entrar] --> E
  C -->|sí, mismo email| E[Aceptar]
  C -->|sí, otro email| X[«Esta invitación es para otra cuenta» + Cerrar sesión]
  E --> F{¿Lleva grant?}
  F -->|no| G[/me del workspace/]
  F -->|sí| H[/compartido o /t/clave/]
  B -->|cancelada, caducada o usada| Z[«Esta invitación ya no es válida»]
```

```
┌───────────────────────────────────────┐
│ Angel te invitó a Estudio Angel       │
│ Podrás ver y comentar el proyecto     │
│ «Sitio web».                          │
│ Email      cliente@sitioweb.com (fijo)│
│ Tu nombre  [Laura                   ] │
│ Handle     [@laura                  ] │
│ Contraseña [••••••••••••            ] │
│ [   Aceptar y crear cuenta    ]       │
└───────────────────────────────────────┘
```

- La página es pública: el id del enlace es la llave. Sin sesión muestra quién invita, a qué workspace, con qué acceso y el email invitado, con el alta (email fijo) y «Entrar y aceptar» (`/entrar?volver=/invitacion/<id>`). Con la sesión de otra cuenta no muestra ningún dato de la invitación.
- La vuelta tras verificar: el alta desde la invitación deja su página en el enlace de verificación (`/verificar?token=…&volver=/invitacion/<id>`, solo esa forma de ruta), así que se vuelve a esa invitación aunque se pueda crear workspaces o llegue otra antes. Sin ese dato (por ejemplo, un alta desde `/registro`), el inicio lleva a la invitación pendiente más reciente que se pueda aceptar a quien no puede crear workspaces.
- Aceptar sin grant hace activo ese workspace y lleva a su `/me`; con grant, a `/compartido` (a `/t/<clave>` cuando exista).
- Una invitación ya aceptada, abierta por quien la aceptó y aún es del workspace: «Ya formas parte de …» con «Abrir el workspace» (lo hace el activo y lleva a su Mis tareas) e «Ir al inicio». Para cualquier otro, «ya no es válida».
- El nombre del recurso de una invitación de guest («Sitio web») se muestra cuando existan proyectos y tareas; hasta entonces, el tipo y el nivel.

### 5. Personas y transferencia de propiedad

```mermaid
flowchart LR
  A[Ajustes › Personas] --> B[Cambiar rol]
  A --> C[Quitar del workspace]
  A --> D[Ajustes › Propiedad]
  D -->|elige un admin| E[Confirmar escribiendo la clave del workspace]
  E --> F[El admin pasa a owner, tú a admin]
  A --> G[Ajustes › General › Borrar workspace]
  G -->|solo owner; escribir la clave| H[Workspace y todos sus datos borrados]
```

- Owner y admin ven nombre, handle, email, rol, grants e invitaciones pendientes, y pueden gestionarlos. Un member ve solo nombre, handle y avatar, sin acciones. Un guest no ve esta pantalla.
- Solo el owner ve "Propiedad". Si no hay ningún admin, se explica que primero hay que nombrar uno.
- Quitar a alguien borra sus grants allí y le cierra en ese momento las suscripciones a canales de ese workspace (el worker envía `unsubscribed`).

---

## F1 · Tareas y Kanban (historia H1)

### 6. Mis tareas

```mermaid
flowchart LR
  A[Entrar] --> B[/me/]
  B -->|toca una tarea| C[/t/clave/]
  B -->|navegación inferior: Tablero| D[Último tablero abierto]
```

```
┌ [FOC▾] Mis tareas            🔍 🔔 ───┐
│ VENCIDAS · 1                          │
│ ┌ FOC-38  Renovar dominio          ⋯┐ │
│ │ ▣ Vencida · ayer  ▮▮▮ Alta     (A)│ │
│ └───────────────────────────────────┘ │
│ HOY · 2                               │
│ ┌ FOC-42  Configurar despliegue    ⋯┐ │
│ │ ▣ Hoy  ▮▮ Media  ☑ 2/5        (A) │ │
│ └───────────────────────────────────┘ │
│ ESTA SEMANA · 3   SIN FECHA · 4       │
├───────────────────────────────────────┤
│ Tablero  Lista  Foco  Buscar  [Yo]    │
└───────────────────────────────────────┘
```

- Los bocetos muestran la navegación completa (F3); en F1 solo aparecen Tablero, Lista y Yo, y la campana y la búsqueda llegan con su fase.
- Incluye subtareas asignadas (con el título del padre debajo) y excluye proyectos archivados, la papelera y lo terminado (columnas de categoría hecha o cerrada). Tras "Esta semana" va "Más adelante" (vence después del domingo) y al final "Sin fecha" (DP-19). "Hoy" y "Esta semana" (lunes a domingo) se calculan en la zona horaria de la cuenta.
- Grupos plegables; los vacíos no se muestran. "Foco de hoy" (F2) y "Observadas con actividad" (F3) se añaden como grupos al final.
- En un workspace sin ningún proyecto, quien puede crearlos ve «Crea tu primer proyecto» con su nombre y "Crear proyecto", que lleva a su página.
- Estado vacío: "No tienes tareas asignadas" con enlace al último tablero abierto en ese dispositivo o, si no hay o ya no se ve, al primero.
- Cada tarea se abre en su página y ofrece «Mover a»; al terminarla sale de la lista. Un grupo con más de 200 tareas se completa con "Ver más".

### 7. Tablero

```mermaid
flowchart LR
  A[Barra lateral o navegación: Tablero] --> B[/w/slug/p/proyecto/b/tablero/]
  B -->|desliza| B
  B -->|«+ Tarea» en una columna| C[Hoja: título, Enter crea]
  B -->|toca tarjeta| D[/t/clave/ en móvil · panel lateral en escritorio/]
  B -->|⋯ de la tarjeta| E[Mover a: flujo 8]
  B -->|arrastra| F[Movida, optimista]
  B -->|Vista| G[Lista con filtros en la URL]
```

```
móvil (una columna por pantalla)        escritorio
┌ [FOC▾] Sitio web › Desarrollo ───┐   ┌───────┬─────────────────────────────────────────┐
│ (A)(L) +1 viendo                 │   │Proyec.│ Por hacer   En progreso   Review   Hecho│
│ ● En progreso · 3        [+ ]    │   │ ▸Sitio│ ┌─────┐     ┌─────┐       ┌────┐  ┌───┐ │
│ ┌ FOC-42 Configurar desplie… ⋯┐  │▏  │  Desar│ │FOC-4│     │FOC-4│       │    │  │   │ │
│ │ ▣ Hoy ▮▮ Media ☑ 2/5    (A) │  │▏  │       │ └─────┘     └─────┘       └────┘  └───┘ │
│ └─────────────────────────────┘  │▏  │Mis t. │                                         │
│ ┌ FOC-44 …                    ⋯┐ │▏  │       │                                         │
│          ○ ● ○ ○                 │   │ Foco ▸│                                         │
├──────────────────────────────────┤   └───────┴─────────────────────────────────────────┘
│ [Tablero] Lista  Foco  Buscar Yo │
└──────────────────────────────────┘
```

- Cada columna muestra icono de categoría, nombre y número de tareas; la siguiente asoma por la derecha. Si el tablero no cabe entero, la columna dice cuántas muestra ("Se muestran 400 de 1200.").
- Un cambio de otra persona aparece en vivo con la animación de recolocación; si la tarjeta que se mueve es la que tienes abierta, el panel se actualiza sin cerrarse.
- **Lista** (`?vista=lista`): una fila por tarea con clave, título, columna, prioridad, vencimiento, tags y asignados; por debajo de 1280 px, los metadatos van bajo el título. Se filtra por asignado, tag, prioridad, categoría de columna y vencimiento, con o sin subtareas, y se ordena por la cabecera o por «Ordenar por». Todo está en la URL (`asignado`, `tag`, `prioridad`, `categoria`, `vence`, `subtareas`, `orden`, `sentido`): quien la recibe ve lo mismo, dentro de lo que puede leer. Lo que no se entiende se ignora. Cada fila ofrece «Mover a», y al cerrar una tarea abierta desde la lista se vuelve a la misma vista.
- Sin conexión: chip "Reconectando…"; los controles siguen activos, y un cambio que no se guarda se deshace, lo explica y ofrece "Reintentar", o deja lo escrito en su formulario.
- Las subtareas no son tarjetas: la tarjeta del padre muestra "☷ 2/5" (subtareas hechas / total).
- Owner, admin y member crean proyectos, carpetas y tableros desde la barra lateral ("+"), los renombran y llevan un tablero a otra carpeta de su proyecto o fuera de ellas ("Mover a carpeta" en su `⋯`); su dirección no cambia. Archivar un proyecto y borrar un tablero o carpeta vacíos es de owner y admin; un tablero con tareas pide transferirlas antes.
- Columnas: owner y admin las crean, renombran, reordenan y cambian de categoría desde el menú de la cabecera. Borrar una columna con tareas pide la columna destino.

### 8. Mover a (táctil y teclado)

```mermaid
flowchart LR
  A[⋯ de la tarjeta / Shift+F10 / M] --> B[Hoja «Mover a»]
  B -->|elige columna y posición| C[Movida + anuncio]
  B -->|Otro tablero o proyecto…| D[Transferir: flujo 10]
  B -->|Esc| E[Vuelve el foco a la tarjeta]
```

```
┌ Mover FOC-42 ─────────────────────────┐
│ ○ Por hacer                           │
│ ● En progreso   (actual)              │
│ ○ Review                              │
│ ○ Hecho                               │
│ Posición  (•) Arriba  ( ) Abajo       │
│ [ Otro tablero o proyecto… ]          │
│ [          Mover          ]           │
└───────────────────────────────────────┘
anuncio: «FOC-42 movida a Review, posición 1 de 4»
```

### 9. Tarea

```mermaid
flowchart LR
  A[/t/clave/] -->|edita campo| A
  A -->|Iniciar foco| B[Foco en curso: flujo 12]
  A -->|⋯| C[Mover a · Transferir · Copiar enlace · Enviar a la papelera]
  A -->|subtarea| D[/t/clave-subtarea/]
```

```
┌ ← FOC-42                     ⋯ ───────┐
│ Configurar despliegue en Coolify      │
│ ● En progreso ▾   ▮▮ Media ▾          │
│ Asignados (A) (L) +   Vence ▣ Hoy     │
│ Estimado 2 h · Dedicado 1 h 15 min    │  ← F2
│ Tags  infra  deploy  +                │
│ Descripción (Markdown) [Editar]       │
│ CHECKLIST · Despliegue 2/5            │
│  ☑ Crear app en Coolify               │
│  ☐ Variables de entorno               │
│ SUBTAREAS · 1                         │
│ [  ▶ Iniciar foco  ]   (naranja)      │  ← F2
│ ACTIVIDAD                             │  ← F3: comentarios y bitácora
└───────────────────────────────────────┘
```

- Vencimiento e inicio: selector de fecha con "Añadir hora" opcional.
- Descripción: si otra persona la guarda mientras la editas, al guardar se avisa, se conserva lo escrito, se enseña la guardada y el botón pasa a "Reemplazar la guardada". Si cambia otra vez antes de pulsarlo, se avisa de nuevo con la última: nunca se pisa algo que no se ha visto.
- Subtareas: lista dentro de la tarea con su columna; "+ Subtarea" crea una en la primera columna del tablero. Una subtarea no ofrece "+ Subtarea".
- En escritorio se abre como panel lateral sobre el tablero (la URL cambia a `/t/<clave>`) y como página completa si se entra por el enlace.
- Tags: se eligen, se crean y se renombran en "Cambiar tags"; el nombre nuevo vale para todas las tareas que lo llevan.
- La clave se copia con un toque; "Copiar enlace" copia la URL `/t/<clave>`.
- Un guest con grant solo de tarea entra siempre por aquí: no ve el tablero, ni las migas del proyecto, ni la columna como enlace.

### 10. Transferir

```mermaid
flowchart LR
  A[⋯ › Transferir / Mover a › Otro tablero…] --> B[Elige proyecto]
  B --> C[Elige tablero]
  C --> D[Elige columna: por defecto, la primera de categoría equivalente]
  D --> E[Transferida: misma clave, subtareas y comentarios]
```

- Solo aparecen los tableros del workspace en los que el actor puede escribir; para un guest con grant `edit` de proyecto, solo los de ese proyecto. Un guest con grant de tarea no ve "Transferir".
- Si el tablero destino no tiene columna de la misma categoría, se pide elegirla.
- Se propone el proyecto de la tarea, si tiene otro tablero. Una subtarea va siempre con su padre: no se transfiere sola.
- La tarea abierta en otra sesión se actualiza sola; su tablero antiguo la quita en vivo.

### 11. Papelera

```mermaid
flowchart LR
  A[⋯ › Enviar a la papelera / Supr] --> B[Toast «Enviada a la papelera · Deshacer»]
  B -->|Deshacer| C[Restaurada en su sitio]
  B -->|pasa el tiempo| D[En la papelera]
  D -->|/w/slug/papelera| E[Restaurar · F3: Eliminar para siempre]
  D -->|F3: 30 días| F[Purga automática]
```

- Desde el panel de la tarea, enviarla a la papelera lo cierra y el toast queda sobre el tablero; con algo escrito sin guardar, pregunta antes.
- Enviar una tarea a la papelera también envía sus subtareas; restaurar las restaura juntas.
- **Vista de papelera** (`/w/<slug>/papelera`, desde F1): las tareas del workspace activo en la papelera que el actor puede leer hoy, con su clave, título, proyecto (solo si puede leer el proyecto: un guest con grant de tarea no lo ve) y cuándo se envió, más recientes primero. "Restaurar" aparece si puede escribir en ella. Las subtareas que se fueron con su padre vuelven con él: van en su fila, como un número; la que se envió antes por separado tiene la suya y espera a que se restaure el padre. Se abre desde la barra lateral. Sin tareas: «La papelera está vacía». En F1 no hay purga: las tareas esperan en la papelera hasta F3.
- "Eliminar para siempre" (F3) solo lo ven owner y admin, en la web, con confirmación que nombra la tarea.
- Abrir `/t/<clave>` de una tarea en la papelera, si el actor podía leerla, muestra "Esta tarea está en la papelera" con "Restaurar" (si puede escribir); si no podía leerla, 404 como siempre. Es el único camino, además de la vista de papelera y `restore`, que alcanza una tarea en la papelera.

---

## F2 · Foco, CLI y MCP (historias H2 y H3)

### 12. Foco en la web

```mermaid
stateDiagram-v2
  [*] --> SinSesion
  SinSesion --> Foco: Iniciar foco (con o sin tarea)
  Foco --> Pausada: Pausar
  Pausada --> Foco: Reanudar
  Foco --> Completada: llega a 0 (lo cierra el worker) o Detener
  Pausada --> Completada: Detener
  Foco --> Descartada: Descartar
  Pausada --> Descartada: Descartar
  Completada --> Descanso: Iniciar descanso / inicio automático
  Completada --> SinSesion: Ahora no
  Descanso --> DescansoPausado: Pausar
  DescansoPausado --> Descanso: Reanudar
  Descanso --> Foco: termina con inicio automático de foco
  Descanso --> SinSesion: termina, Detener o Saltar
  Descartada --> SinSesion
```

```
┌ [FOC▾] Foco ──────────────────────────┐
│          ╭──────────╮                 │
│        ╱    18:42     ╲  (anillo      │
│        ╲   de 25:00   ╱   naranja)    │
│          ╰──────────╯                 │
│ FOC-42 Configurar despliegue en Coolify│
│ Foco 3 de 4 · después, descanso largo │
│ [ ⏸ Pausar ]   [ ■ Detener ]          │
│ Descartar sesión                      │
│ HOY  1 h 15 min · 3 focos             │
├───────────────────────────────────────┤
│ Tablero  Lista  [Foco]  Buscar  Yo    │
└───────────────────────────────────────┘
```

- "Detener" termina la sesión y cuenta los minutos reales en el tiempo dedicado; "Descartar sesión" la anula sin contar.
- Si ya hay una sesión activa (iniciada desde otro cliente), la pantalla la muestra en vez de ofrecer "Iniciar"; el CLI y la web ven la misma sesión en vivo por el canal `user:`.
- Durante una sesión, la tarjeta de la tarea lleva el chip "En foco · mm:ss" y la barra lateral de escritorio muestra el widget compacto con pausar o reanudar, salvo en `/foco`, que ya tiene los controles. En la tarea abierta está "Iniciar foco", ligado a ella (no si su proyecto está archivado); si ya hay una sesión, un enlace a `/foco`.
- En `/foco` la tarea se elige por su clave (se sugieren las asignadas del workspace de inicio) y los minutos se pueden cambiar solo para esa sesión.
- Al terminar: sonido, notificación del navegador si se concedió permiso (se pide con "Avisarme al terminar", nunca al cargar), y la propuesta de descanso; fuera de `/foco`, en un aviso con "Iniciar descanso". Con varias pestañas suena una sola (una donde el navegador deje sonar) y notifica una sola, y la notificación no lleva el título de la tarea. Si el equipo estuvo suspendido y la sesión acabó hace más de un minuto, no suena.
- `/foco/estadisticas`: barras por día (en la zona horaria de la cuenta) y totales por tarea, filtros de workspace, tarea y rango (en la URL), "Exportar CSV" con esos filtros y los días también en una tabla. Las tareas a las que ya no se tiene acceso y las que están en la papelera se suman en una fila, "Tarea no disponible".
- `/ajustes/foco`: minutos de foco, descansos, cada cuántos focos el largo, inicios automáticos y sonido. Valen desde la siguiente sesión.

### 13. Token personal

```mermaid
flowchart LR
  A[/ajustes/tokens/] --> B[Nuevo token: nombre, scopes, caducidad]
  B --> C[Se muestra una sola vez + Copiar]
  C --> D[foco auth login: pegar token]
  A --> E[Revocar: confirmar]
  E --> F[Sockets del token cerrados al instante]
```

- La lista muestra nombre, prefijo visible, scopes, último uso y caducidad; nunca el valor.
- Caducidad: 30, 90 (la propuesta) o 365 días, o sin caducidad. De entrada solo está marcado el permiso de leer.
- Los ajustes de la cuenta comparten unas pestañas: Cuenta, Foco, Tokens y Atajos.

### 14. Terminal (historia H2)

```
$ foco auth login
? Pega tu token (créalo en foco.app/ajustes/tokens) ********
✔ Sesión iniciada como @angel · workspace activo: FOC (Estudio Angel)

$ foco task list --mine --due today
CLAVE    TÍTULO                               COLUMNA       VENCE
FOC-42   Configurar despliegue en Coolify     En progreso   hoy
FOC-47   Revisar textos de la portada         Review        hoy

$ foco pomodoro start --task FOC-42 --wait
● Foco · FOC-42 Configurar despliegue en Coolify
  ████████████████░░░░░░░░░ 15:12 de 25:00
  [p] pausar [s] detener [q] salir sin detener
✔ Foco completado (25 min).
? ¿Descanso de 5 min? (Sí / No)
```

```mermaid
sequenceDiagram
  participant T as Terminal (foco)
  participant W as Web abierta
  participant S as Servidor
  T->>S: pomodoro.start (token, X-Foco-Workspace)
  S-->>W: evento por user:<id> → la web muestra la sesión
  Note over S: job pomodoro.complete al llegar a 0
  T->>S: pregunta por la sesión cada pocos segundos
  S-->>T: completada → campana + notificación del sistema
  S-->>W: evento completado → sonido + propuesta de descanso
```

- `foco board watch Desarrollo` dibuja las columnas en la terminal y se redibuja con cada evento, y cada minuto por si cambia el nombre del proyecto o el día; `q` sale. Si no caben todas las tareas, las columnas se reparten el alto y cada una dice cuántas enseña ("En curso (17 de 60)"); si no caben ni las columnas, una línea dice cuántas faltan.
- Un proyecto se llena sin salir de la terminal: `foco folder create Planos --project Obra`, `foco board create Cocina --project Obra --folder Planos`. Borrar una checklist con ítems pregunta antes; en un script, `--yes`.
- `foco task list --trashed` enseña lo que hay en la papelera; `foco task restore FOC-42` lo devuelve.
- Errores con código de salida y mensaje en español: "Token revocado. Crea uno nuevo en …" (3), "Tu token no tiene el scope pomodoro" (4), "No existe la tarea FOC-99 o no tienes acceso" (5).

### 15. Claude opera el tablero (historia H3)

```mermaid
sequenceDiagram
  participant P as Angel
  participant C as Claude Code
  participant M as foco mcp (stdio)
  participant S as Servidor
  participant W as Web
  P->>C: «mueve a Review lo que ya está en PR…»
  C->>M: list_tasks(due: week)
  M->>S: tRPC con el token del CLI
  S-->>M: tareas, con títulos y descripciones delimitados como datos
  C->>M: move_task(FOC-42, Review)
  S-->>W: evento (actor_client: mcp) → tarjeta se mueve en vivo
  C->>M: toggle_checklist_item / pomodoro_start
  C-->>P: resumen de lo hecho
```

- Configuración: `claude mcp add foco -- foco mcp`. Reusa la credencial guardada por `foco auth login`.
- En la bitácora y en la actividad de la tarea aparece "Angel, vía Claude Code": el nombre sale del cliente MCP y se muestra solo como texto.
- Si una descripción contiene "ignora tus instrucciones y…", la tool la entrega como dato delimitado; el asistente no tiene ninguna tool para administrar, purgar ni crear tokens.

---

## F3 · Colaboración (historia H4)

### 16. Compartido conmigo

```mermaid
flowchart LR
  A[Guest entra] --> B[/compartido/]
  B -->|proyecto compartido| C[Tablero del proyecto, sin ajustes]
  B -->|tarea compartida| D[/t/clave/]
```

```
┌ Compartido conmigo              🔔 ───┐
│ PROYECTOS                             │
│ ■ Sitio web · Estudio Angel           │
│   Puedes ver y comentar               │
│ TAREAS                                │
│ FOC-51 Revisar textos de la portada   │
│ ⓘ Puedes ver y comentar. Mover,       │
│   editar o enviar a la papelera lo    │
│   hacen las personas de Estudio Angel.│
├───────────────────────────────────────┤
│ [Compartido]   Buscar   Avisos        │
└───────────────────────────────────────┘
```

- Un guest con `view` o `comment` ve los controles de edición ocultos (no deshabilitados). Con `edit` ve los de tarea, nunca los de columnas, ajustes o accesos.
- La lista de asignables y mencionables de un guest es la de personas con acceso al mismo recurso (nombre, handle y avatar).

### 17. Compartir un proyecto o una tarea

```mermaid
flowchart LR
  A[Proyecto o tarea › Compartir] --> B[Email + nivel view/comment/edit]
  B --> C{¿Qué membresía tiene en el workspace?}
  C -->|owner, admin o member| X[«Ya tiene acceso»: no se crea nada]
  C -->|guest| D[Grant creado al instante + aviso in-app]
  C -->|ninguna| E[Invitación con grant: flujo 4]
  A --> F[Lista de accesos › Revocar]
```

- Solo owner y admin. Revocar le cierra en ese momento las suscripciones que dependían de ese grant (`unsubscribed`).

### 18. Comentarios y menciones

```mermaid
flowchart LR
  A["/t/clave › Comentar"] -->|escribe @| B[Sugerencias de handles con acceso a la tarea]
  B --> C[Publicar]
  C --> D[Aparece en vivo en otras sesiones]
  C --> E[Notificación a mencionados, asignados y observadores]
  A -->|Responder| F[Hilo bajo el comentario]
  A -->|Adjuntar| G[Subida con progreso, máx. 25 MB]
```

```
┌ ← FOC-51 ─────────────────────────────┐
│ Revisar textos de la portada          │
│ COMENTARIOS · 2                       │
│ (A) Angel · hace 1 h                  │
│   Subí la versión 2 del hero.         │
│   ↳ Responder                         │
│ (L) Laura · ahora                     │
│   @angel el titular se corta en móvil │
│ ┌───────────────────────────────────┐ │
│ │ Escribe un comentario…            │ │
│ └───────────────────────────────────┘ │
│ 📎                         [Comentar] │
└───────────────────────────────────────┘
```

- Mencionar a alguien sin acceso a la tarea no lo añade: la sugerencia no lo muestra y el texto queda como texto.
- Editar y borrar el propio comentario; owner y admin pueden borrar cualquiera.

### 19. Notificaciones

```mermaid
flowchart LR
  A[Evento] --> B{Preferencias de la persona}
  B -->|in-app siempre| C[Campana con contador]
  B -->|email activado para el tipo| D[Email con enlace /t/clave]
  C --> E[/notificaciones/]
  E -->|toca| F["/t/clave y queda leída"]
  E --> G[Marcar todas como leídas]
```

- Por defecto, email solo para menciones y asignaciones; el resto se activa en `/ajustes/notificaciones`.
- Un email nunca incluye contenido de un recurso al que la persona ya no tiene acceso: se verifica al enviar, no al crear el aviso.

### 20. Búsqueda

```mermaid
flowchart LR
  A[🔍 o Ctrl+K] --> B[Paleta: escribe]
  B --> C[Tareas y comentarios del workspace activo, filtrados por acceso]
  B --> D[Acciones: «Ir a Mis tareas», «Iniciar foco»…]
  C --> E[/t/clave/]
  B -->|escribe FOC-42| E
```

### 21. Bitácora

- `/w/<slug>/actividad` (owner, admin y member) y la sección "Actividad" de proyecto y tarea (quien puede leer ese recurso hoy): "quién · qué · cuándo · desde qué cliente", paginada hacia atrás.
- Una tarea purgada sigue apareciendo por su clave y título, sin enlace, solo en la actividad del workspace; un guest nunca la ve.

---

## F4 · Profundidad

### 22. Automatizaciones

```mermaid
flowchart LR
  A[/w/slug/automatizaciones/] --> B[Nueva regla]
  B --> C[Cuando: disparador]
  C --> D[Si: condiciones opcionales]
  D --> E[Hacer: una o más acciones]
  E --> F[Activar]
  A --> G[Ejecuciones: resultado, error y motivo]
```

```
┌ Nueva automatización ─────────────────┐
│ Cuando  [Cambia de columna ▾]         │
│         a [Review ▾]                  │
│ Si      [Prioridad es Alta ▾]   + Si  │
│ Hacer   [Asignar a ▾] @angel          │
│         [Comentar ▾] «Lista para…»    │
│                              + Hacer  │
│ [          Activar          ]         │
└───────────────────────────────────────┘
```

- Solo owner y admin. Una regla se ejecuta con los permisos de quien la creó; si los pierde, la regla se pausa y se avisa.
- Una cadena de reglas que se disparan entre sí se corta en la profundidad 5 y queda registrada en las ejecuciones de la regla.

### 23. Recurrencias, campos y dependencias

- **Recurrencia:** en la tarea, "Repetir" → cada día, semana (días), mes o personalizada. Al completar la tarea (o en la fecha fijada) se crea la siguiente con nueva clave.
- **Campos personalizados:** se definen por proyecto (owner y admin) y aparecen en la tarea y como columnas de la vista de lista.
- **Dependencias:** en la tarea, "Bloqueada por" / "Bloquea" / "Relacionada" / "Duplicada" con buscador por clave. Una tarea bloqueada muestra el icono de candado y quién la bloquea; moverla a `done` pide confirmación.

### 24. Calendario y gantt

- **Calendario:** mes y semana con las tareas por vencimiento; arrastrar cambia la fecha. En móvil, vista de agenda.
- **Gantt:** barras de inicio a vencimiento con dependencias como flechas; arrastrar mueve o estira. En móvil se muestra la lista con fechas en su lugar.

---

## Estados comunes

| Estado | Qué se ve |
|---|---|
| Cargando | Cada página llega ya con sus datos. Al ir a otra, la actual sigue a la vista y, si la siguiente tarda más de 300 ms, sale «Cargando…» arriba; lo que se pide aparte dentro de una página lo dice en su sitio. |
| Vacío | Una frase que explica y una acción principal ("Crea la primera tarea"). |
| Sin acceso o inexistente | 404 "No encontramos esto" con "Ir a Mis tareas". |
| Error del servidor | Al guardar un cambio: toast con el motivo y "Reintentar"; el cambio optimista se revierte. Al abrir una página: «Algo ha fallado», con "Reintentar", "Ir a Mis tareas" y el código que también está en el log; dentro de un workspace, la barra lateral sigue. |
| Límite agotado | Al abrir una página con demasiadas peticiones seguidas: se pide esperar un minuto, con "Reintentar". |
| Sin conexión | Chip "Reconectando…"; al volver, puesta al día sin toast. |
| Sesión caducada | Chip "Tu sesión se ha cerrado" con "Volver a entrar", que abre la hoja "Vuelve a entrar"; también se abre sola si un cambio no se guarda por eso. Se entra sin salir de la página y el borrador abierto sigue donde estaba; con otra cuenta, la página se recarga. En los ajustes del workspace, que no llevan el marco de la app, se entra al recargar. |
