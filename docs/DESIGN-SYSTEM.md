# Sistema de diseño de Foco

> Única fuente de colores, tipografía, espaciado, radios, movimiento, puntos de corte y reglas visuales. El código usa solo las variables CSS de este documento; ningún color suelto. Las pantallas concretas están en [FLUJO](./FLUJO.md) y en el [lienzo de pantallas](https://claude.ai/artifact/PwNEDGTiPXFC1YzYbwkfrr).

## 1. Principios

- **Es una herramienta, no una página de ventas.** Densidad media, sin decoración, todo al servicio de ver y mover trabajo.
- **Plano.** Sin sombras ni degradados. La elevación se marca con el fondo (`--color-card` sobre `--color-background`) y un borde de 1 px.
- **El naranja significa "estás en foco"** y nada más: sesión en curso, botón "Iniciar foco" y la marca de tarea en foco. Nunca en otras llamadas a la acción, avisos ni enlaces.
- **El color nunca es la única señal.** Categoría, prioridad, vencimiento y estado de lectura llevan además icono o texto.
- **Accesible por construcción:** WCAG 2.2 AA en claro y en oscuro, verificado por script en CI.

## 2. Color

Variables CSS en `:root` (claro) y en `.dark` (oscuro), definidas como tokens de Tailwind en `@theme`.

| Token | Uso | Claro | Oscuro |
|---|---|---|---|
| `--color-background` | Fondo de la app | `#F0FDFA` | `#0F1F1E` |
| `--color-foreground` | Texto principal | `#134E4A` | `#E6FFFA` |
| `--color-card` | Tarjetas, paneles, barras | `#FFFFFF` | `#162A28` |
| `--color-muted` | Columnas del tablero, chips neutros | `#E8F1F4` | `#1E3634` |
| `--color-muted-foreground` | Texto secundario, claves de tarea | `#475569` | `#A3C4BF` |
| `--color-border` | Bordes decorativos (tarjetas, divisores) | `#D5EEEA` | `#2A4845` |
| `--color-input` | Bordes de controles (inputs, selects) | `#0D9488` | `#5B8C86` |
| `--color-ring` | Anillo de foco del teclado | `#0D9488` | `#2DD4BF` |
| `--color-primary` | Botón primario, selección, iconos activos | `#0F766E` | `#2DD4BF` |
| `--color-primary-hover` | Botón primario al pasar el puntero | `#115E59` | `#5EEAD4` |
| `--color-on-primary` | Texto sobre primario | `#FFFFFF` | `#042F2E` |
| `--color-link` | Texto teal: enlaces, marca | `#0F766E` | `#5EEAD4` |
| `--color-brand-soft` | Fondos teal suaves (navegación activa, chip de workspace) | `#CCFBF1` | `#134E4A` |
| `--color-on-brand-soft` | Texto sobre `brand-soft` | `#0F766E` | `#CCFBF1` |
| `--color-focus` | Solo foco: botón "Iniciar foco", anillo del contador | `#EA580C` | `#FB923C` |
| `--color-on-focus` | Texto sobre `focus` | `#1C0A00` | `#1C0A00` |
| `--color-focus-text` | Texto naranja de foco sobre tarjeta o fondo | `#C2410C` | `#FDBA74` |
| `--color-focus-soft` | Chip "En foco", fondo del anillo | `#FFEDD5` | `#431407` |
| `--color-on-focus-soft` | Texto sobre `focus-soft` | `#9A3412` | `#FDBA74` |
| `--color-destructive` | Botón de acción destructiva | `#DC2626` | `#F87171` |
| `--color-on-destructive` | Texto sobre `destructive` | `#FFFFFF` | `#1C0A00` |
| `--color-destructive-text` | Texto de error, "Cancelar invitación" | `#B91C1C` | `#FCA5A5` |
| `--color-destructive-soft` / `--color-on-destructive-soft` | Chip "Vencida" | `#FEE2E2` / `#B91C1C` | `#450A0A` / `#FCA5A5` |
| `--color-success-text` | Texto de éxito, columna `done` | `#166534` | `#4ADE80` |
| `--color-success-soft` / `--color-on-success-soft` | Chip de éxito | `#DCFCE7` / `#166534` | `#052E16` / `#86EFAC` |
| `--color-warning-text` | Texto de aviso | `#854D0E` | `#FACC15` |
| `--color-overlay` | Capa detrás de diálogos y hojas | `#000000` al 50 % | `#000000` al 60 % |
| `--color-warning-soft` / `--color-on-warning-soft` | Chip "Hoy" | `#FEF3C7` / `#854D0E` | `#422006` / `#FDE68A` |

**Botón primario con texto blanco.** El teal más claro `#0D9488` con texto blanco solo da 3,74:1. Por eso el botón usa `#0F766E` (teal-700), que con blanco da 5,47:1. `#0D9488` queda solo para bordes de control y anillo de foco, donde basta 3:1.

### Contraste verificado

Calculado con la fórmula de WCAG el 2026-12-20. Cero pares por debajo del umbral. `scripts/check-contrast.ts` repite el cálculo en CI con estos mismos pares.

| Par (texto o control sobre fondo) | Umbral | Claro | Oscuro |
|---|---|---|---|
| foreground / background · card · muted | 4,5 | 9,09 · 9,48 · 8,27 | 16,23 · 14,36 · 12,28 |
| muted-foreground / background · card · muted | 4,5 | 7,27 · 7,58 · 6,61 | 9,07 · 8,03 · 6,86 |
| on-primary / primary · primary-hover | 4,5 | 5,47 · 7,58 | 7,77 · 9,78 |
| link / background · card · muted | 4,5 | 5,25 · 5,47 · 4,77 | 11,49 · 10,17 · 8,70 |
| on-brand-soft / brand-soft | 4,5 | 4,86 | 8,41 |
| on-focus / focus | 4,5 | 5,40 | 8,49 |
| focus-text / card · background · muted | 4,5 | 5,18 · 4,97 · 4,52 | 8,92 · 10,08 · 7,63 |
| on-focus-soft / focus-soft | 4,5 | 6,38 | 9,28 |
| on-destructive / destructive | 4,5 | 4,83 | 6,95 |
| destructive-text / card · background · muted | 4,5 | 6,47 · 6,20 · 5,64 | 7,93 · 8,96 · 6,78 |
| on-destructive-soft / destructive-soft | 4,5 | 5,30 | 8,51 |
| success-text / card · background · muted | 4,5 | 7,13 · 6,84 · 6,22 | 8,63 · 9,76 · 7,38 |
| on-success-soft / success-soft | 4,5 | 6,49 | 10,62 |
| warning-text / card · background · muted | 4,5 | 6,85 · 6,57 · 5,98 | 9,82 · 11,10 · 8,40 |
| on-warning-soft / warning-soft | 4,5 | 6,15 | 11,70 |
| input / card · background | 3 | 3,74 · 3,59 | 3,97 · 4,49 |
| ring / background · card | 3 | 3,59 · 3,74 | 9,13 · 8,08 |
| primary / card · background · muted (iconos activos) | 3 | 5,47 · 5,25 · 4,77 | 8,08 · 9,13 · 6,91 |

### Roles semánticos

- **Categorías de columna** (icono + nombre, nunca solo color): `not_started` círculo vacío en `muted-foreground`; `active` círculo en `primary`; `done` check en `success-text`; `closed` círculo tachado en `muted-foreground`.
- **Vencimiento** (chip con icono de calendario y texto): vencida = `destructive-soft`; hoy = `warning-soft`; futura = `muted`. Nunca naranja.
- **Prioridad** `none|low|medium|high|urgent`: icono de barras con 0 a 4 barras llenas más la palabra. Sin color propio.
- **Clave de tarea** (`FOC-42`): fuente monoespaciada, 12 px, `muted-foreground`, con números tabulares; se copia con un clic en el panel de la tarea.
- **Tarea en foco:** chip "En foco · mm:ss" en `focus-soft` y borde izquierdo de 3 px en `focus` en su tarjeta.

## 3. Tipografía

- **Familias:** Plus Jakarta Sans para todo el texto; JetBrains Mono para claves de tarea, comandos y la terminal en las demostraciones. Se cargan con `next/font` (alojadas por Next, `display: swap`), nunca con `@import` en tiempo de ejecución.
- **Escala:** 12 · 14 · 16 (cuerpo) · 18 · 22 · 28 · 32 px, y 48 px solo para el tiempo que falta en `/foco` (`--text-counter`), que se lee de lejos. Interlineado 1,5 en cuerpo y 1,25 en títulos. Pesos 400, 500, 600 y 700.
- **Inputs a 16 px** para que iOS no haga zoom al enfocar.
- Títulos de tarea con `unicode-bidi: isolate` para que un texto de derecha a izquierda no invierta la interfaz.

## 4. Espaciado, radios y elevación

| Token | Valor | Uso |
|---|---|---|
| `--space-1` | 4 px | Separaciones mínimas |
| `--space-2` | 8 px | Entre icono y texto, dentro de chips |
| `--space-3` | 12 px | Relleno de tarjetas |
| `--space-4` | 16 px | Relleno estándar, márgenes de pantalla en móvil |
| `--space-6` | 24 px | Secciones |
| `--space-8` | 32 px | Bloques grandes |
| `--space-12` | 48 px | Márgenes de sección en escritorio |
| `--radius-control` | 6 px | Botones, inputs, chips, casillas |
| `--radius-surface` | 8 px | Tarjetas, diálogos, paneles |
| `--radius-sheet` | 16 px | Esquinas superiores de las hojas inferiores en móvil |

**Sin sombras.** La única excepción visual es la tarjeta que se arrastra: borde de 2 px en `primary` y opacidad 0,9.

## 5. Puntos de corte y estructura de la app

| Ancho | Estructura |
|---|---|
| **< 768 px (móvil, se prueba a 375 y 412)** | Barra superior con chip del workspace, título y acciones de icono. Navegación inferior con 5 destinos: Tablero, Lista, Foco, Buscar, Yo ("Mis tareas", pantalla de inicio). Para un guest: Compartido, Buscar, Avisos. El tablero muestra **una columna por pantalla** con `scroll-snap-type: x mandatory`, el borde de la siguiente asomando 28 px, puntos de paginación y cabecera fija. Los diálogos son hojas inferiores o pantallas completas con botón de volver. |
| **768–1023 px (tablet)** | Barra lateral reducida a iconos (64 px) con tooltip **y** nombre accesible. El tablero muestra 2 o 3 columnas con scroll horizontal dentro de su contenedor. El panel de tarea es una hoja lateral de 420 px. Sin navegación inferior. |
| **1024–1439 px (escritorio)** | Barra lateral completa de 264 px: selector de workspace, árbol Proyecto → Carpeta → Tablero, "Mis tareas" y el widget de foco abajo. Barra superior con migas, cambio de vista, búsqueda (`cmdk`), notificaciones y avatar. El tablero hace scroll horizontal dentro de su contenedor, nunca la página. |
| **≥ 1440 px (escritorio amplio)** | Igual que escritorio, con el contenido limitado a 1600 px de ancho y centrado. El panel de tarea puede quedar fijo a la derecha (560 px) sin tapar el tablero. |

- **Menú de la cuenta:** el avatar abre el nombre y el handle de quien ha entrado, «Ajustes de la cuenta» y «Cerrar sesión». Hasta que exista la barra superior de escritorio, va al pie de la barra lateral, con el nombre, y al pie de la de iconos; en móvil, en la barra superior.
- **Selector de workspace:** a quien puede crear uno le ofrece «Nuevo workspace» al final de la lista.
- Nada queda detrás de barras fijas: `env(safe-area-inset-bottom)` en la navegación inferior.
- Sin scroll horizontal de la página en ningún ancho; solo dentro del tablero.
- `overscroll-behavior: contain` en el tablero para evitar el gesto de recargar.

## 6. Componentes

### Botones

| Variante | Fondo | Texto | Borde | Uso |
|---|---|---|---|---|
| Primario | `primary` (hover `primary-hover`) | `on-primary` | — | Una acción principal por pantalla |
| Secundario | `card` | `link` | `input` | Acciones alternativas |
| Fantasma | transparente | `link` | — | Acciones terciarias, "Ver" |
| Foco | `focus` | `on-focus` | — | Solo "Iniciar foco" y "Reanudar" |
| Destructivo | `destructive` | `on-destructive` | — | "Eliminar para siempre", "Quitar del workspace" |

- **Alto mínimo 48 px en móvil y 40 px en escritorio; el área táctil nunca baja de 44 × 44 px** (con relleno invisible si el botón dibujado es menor).
- Radio `--radius-control`, peso 700, transición de color de 150 ms.
- Botones de solo icono: 44 × 44 px con `aria-label`.

### Tarjeta de tarea

- Fondo `card`, borde `border`, radio `--radius-surface`, relleno `--space-3`.
- Orden fijo: clave, título (máximo 3 líneas), fila de metadatos (vencimiento, prioridad, checklist, asignados).
- **Huecos reservados** para avatares, chips y contadores: una actualización en vivo nunca desplaza el contenido (CLS < 0,1).
- Botón `⋯` de 44 px que abre "Mover a" y el resto de acciones. Al pasar el puntero el borde cambia a `primary`; sin desplazamientos ni escalado.

### Inputs y selects

- Alto 48 px, borde `input`, radio `--radius-control`, texto 16 px.
- Foco: borde `primary` y contorno de 2 px en `ring` con 1 px de separación.
- Etiqueta visible siempre encima; ayuda y error debajo, el error en `destructive-text` con icono.

### Diálogos y hojas

- Escritorio: diálogo centrado de hasta 520 px, relleno 24 px, fondo de la capa `--color-overlay` sin desenfoque.
- Móvil: hoja inferior con asa y esquinas de 16 px (acciones como "Mover a") o pantalla completa con botón de volver (formularios, tarea).

### Toasts

- Abajo en móvil, abajo a la derecha en escritorio. **Duración única: 5 s**, también para los que ofrecen "Deshacer". Se pausan con el puntero encima o con el foco dentro.
- Se anuncian en una sola región `role="status"`.

## 7. Arrastre y teclado

- Arrastre nativo del navegador (`pragmatic-drag-and-drop`). En táctil, la pulsación larga del sistema inicia el arrastre; sin retrasos artificiales.
- Zona de destino: contorno discontinuo de 2 px en `primary`; la cabecera de la columna destino toma fondo `muted`.
- **El teclado no arrastra.** Cada tarjeta tiene "Mover a" en su menú (botón `⋯`, `Shift+F10` o la tecla de menú), con las columnas del tablero, la posición (arriba o abajo) y "Otro tablero o proyecto…".
- **Atajos** (solo con el foco dentro del tablero o de la lista):
  - Con modificador, siempre activos: `Alt+←/→` cambia de columna, `Alt+↑/↓` cambia la posición. Si la tarjeta pasa de lo que la columna enseña, el foco queda en "+ Tarea" de esa columna.
  - De una sola tecla, **desactivables y reasignables en Ajustes** (WCAG 2.1.4): `M` abre "Mover a", `E` edita, `Supr` envía a la papelera (con "Deshacer"; mantenida pulsada no repite).
  - En la lista solo valen los de una tecla: sus filas no están en columnas.
- Cada resultado se anuncia en la región `role="status"`: "FOC-42 movida a Hecho, posición 1 de 4".

## 8. Movimiento

| Interacción | Duración | Curva | Notas |
|---|---|---|---|
| Cambios de color, borde u opacidad al pasar el puntero o enfocar | 150 ms | ease | Nunca tamaño ni posición. |
| Tarjeta recolocada por otra persona | 200 ms | ease-out | Se desliza desde donde estaba, para poder seguirla con la vista. También al deshacerse un movimiento rechazado. |
| Abrir hoja o diálogo | 200 ms entrada, 150 ms salida | ease-out / ease-in | La salida es más rápida que la entrada. |
| Toast | 200 ms | ease-out / ease-in | Entrada y salida. |
| Menú o contenido que se despliega | 150 ms, solo entrada | ease-out | Fundido. Al cerrarlo se quita en el acto: lo de debajo ocupa su sitio y no hay nada que tapar. |
| Anillo del contador de foco | continuo | lineal | Se repinta una vez por segundo con el tiempo que dicta el servidor. |

**Regla única con `prefers-reduced-motion: reduce`:** no se mueve ni cambia de tamaño nada. Los cambios de estado usan solo opacidad en 100 ms o menos, las tarjetas aparecen directamente en su nuevo sitio y el anillo de foco se sustituye por el tiempo en números. Sin esa preferencia, ningún cambio de estado es instantáneo, salvo cerrar un menú: siempre una transición de entre 150 y 300 ms.

Posición y tamaño se animan solo con `transform`; color, borde y opacidad, con las transiciones de 150 ms de la tabla. Nada se reproduce ni avanza solo, con una excepción: el contador de una sesión de foco que la persona inició.

## 9. Tiempo real en la interfaz

- Presencia: hasta 3 avatares y "+N" de quienes más lo están viendo, con su sitio reservado; las entradas y salidas se juntan en un solo anuncio de una región `role="status"` propia de esa lista, no una por avatar.
- Los movimientos optimistas se pintan al instante. Si el servidor los rechaza, la tarjeta vuelve a su sitio (200 ms, o al instante con movimiento reducido) y aparece un toast con el motivo.
- Indicador discreto de conexión: si el socket cae, un chip "Reconectando…" en la barra superior (en escritorio, en la esquina superior derecha; con una tarea abierta, también en su panel); al volver, desaparece sin toast. Si lo que se cerró es la sesión, el chip lo dice y ofrece "Volver a entrar", que abre una hoja sin salir de la página.

## 10. Iconos

Lucide, trazo de 2 px, 16, 18 o 20 px. Nunca emoji como icono. Decorativos con `aria-hidden="true"`; los que transmiten algo, con texto visible o `aria-label`.

## 11. Antipatrones

- Sombras, degradados, desenfoques.
- Naranja fuera del estado de foco.
- Colores sueltos en lugar de tokens.
- Escalado o desplazamiento al pasar el puntero.
- Texto literal en componentes (todo sale de `es.json`).
- Destinos deshabilitados con tooltip como única explicación: un destino que aún no existe no se muestra. La navegación de cada fase incluye solo lo ya entregado (por ejemplo, Foco aparece en F2 y Buscar en F3).
- Contenido que se mueve solo o pide atención con animación.

## 12. Lista de comprobación antes de entregar interfaz

- [ ] Solo tokens de este documento; el script de contraste pasa en claro y en oscuro.
- [ ] Naranja solo en la interfaz de foco.
- [ ] Objetivos táctiles de 44 px o más.
- [ ] Probado a 375, 412, 768, 1024 y 1440 px, sin scroll horizontal de página.
- [ ] Operable por teclado, con foco visible y "Mover a" en cada tarjeta.
- [ ] `prefers-reduced-motion` respetado según la regla única.
- [ ] axe sin violaciones.
- [ ] Todo texto visible sale de `es.json`.
