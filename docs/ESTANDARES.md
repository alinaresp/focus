# Estándares de código y de trabajo

> Única fuente de las reglas de código, nombres, commits y "hecho". Las versiones de herramientas están en el [TRD §4](./TRD.md#4-stack-y-versiones); los términos, en el [glosario](../CONTEXT.md); los comandos para ejecutarlo todo, en el [README](../README.md#comandos).

Una regla que no se pueda comprobar automáticamente dice cómo se revisa.

## 1. Reglas no negociables

1. **El dominio vive en `packages/core`.** Ningún archivo de `apps/*`, `packages/api` ni `packages/cli` contiene reglas de negocio, consultas a tablas de dominio ni llamadas a `can()`. Los procedimientos tRPC solo construyen el actor, validan la entrada y llaman a un caso de uso.
2. **Toda mutación de dominio emite su evento** en la misma transacción. Un caso de uso que escribe datos de dominio sin insertar en `events` es un bug. Un test de `core` recorre todos los casos de uso de escritura y lo comprueba. El estado de la sesión (workspace activo, `setActiveWorkspace` de `core`, TRD D38) no es dominio y no emite evento.
3. **Todo acceso pasa por `can()`**, con el recurso resuelto por `core` desde la base, nunca por ids que manda el cliente.
4. **Sin acceso, `NOT_FOUND`.** Nunca se revela que existe algo que el actor no puede ver.
5. **Ningún texto visible en componentes.** Todo lo que lee una persona sale de `apps/web/messages/es.json`. Lo vigilan la regla `react/jsx-no-literals` en `apps/web` (texto escrito en JSX) y el comprobador de texto visible de los E2E (`i18n.no-literal-text-in-components`), que compara con el catálogo todo texto y etiqueta accesible de cada página visitada, también el que llega por una variable. Lo que es dato (de una persona, de un email, una fecha formateada) va dentro de un elemento con `data-user-content`.
6. **Fuente única por dato** (sección 8): si un dato ya vive en otro documento, se enlaza, no se copia.
7. **Bug encontrado a mano, test antes del arreglo.** El test falla primero y pasa después.

## 2. TypeScript

- `strict: true`, más `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` y `noImplicitOverride`. `compilerOptions.types` siempre explícito: la versión de TypeScript del TRD no carga tipos globales por defecto (S3).
- Prohibido `any`. `unknown` en las fronteras y se estrecha con Zod.
- Prohibidos `@ts-ignore` y `@ts-expect-error` sin comentario que diga por qué y qué issue lo resolverá.
- Sin `enum` de TypeScript: uniones de literales derivadas de los esquemas de Zod (`z.enum([...])`).
- Toda entrada externa (tRPC, mensajes del WebSocket, argumentos del CLI, tools MCP, payloads de `NOTIFY`, variables de entorno) se valida con Zod antes de usarla, con límites de tamaño en cada cadena y lista.
- Fechas y horas con `Temporal`. En `core` no se usa `Date` salvo en la frontera con librerías que lo exijan, y se convierte allí mismo.
- Ids: UUID v7 generados en `core`, nunca en el cliente.
- Módulos ESM. Sin exportaciones por defecto salvo donde el framework las exige (páginas y layouts de Next).

## 3. Nombres e idioma

| Qué | Idioma y forma | Ejemplo |
|---|---|---|
| Identificadores de código, tablas, columnas, rutas de API | Inglés; camelCase en TS, snake_case en SQL | `moveTask`, `task_assignees` |
| Comandos, flags, tools MCP y sus parámetros | Inglés, kebab-case en flags, snake_case en tools | `foco task move --to`, `move_task` |
| Términos del dominio en código | El identificador que da el [glosario](../CONTEXT.md) | `watcher`, `grant`, `board` |
| Textos de interfaz, mensajes del CLI, descripciones de tools, errores para personas | Español, con los términos del glosario | "Mover a…", "Tarea enviada a la papelera" |
| Claves de `es.json` | Inglés, por pantalla y componente | `board.card.moveTo` |
| Documentación | Español | — |
| Commits y PRs | Tipo y ámbito en inglés, título y cuerpo en español (§9) | `feat(core): ✨ transferir tareas entre tableros` |

## 4. Estructura y dependencias

- Dirección única de dependencias: `apps/web` → `packages/api` → `packages/core`. Web y worker importan además de `core` la instancia de Better Auth y casos de uso, nunca `can()` directamente. `packages/cli` → `packages/api` (solo tipos), los esquemas de `core/src/schemas/` y `@trpc/client`. `core` no importa nada de `apps` ni de `api`.
- Un caso de uso por archivo en `core/src/usecases/<área>/<verbo>.ts`, definido con `writeUseCase` o `readUseCase` (`core/src/usecases/define.ts`), con su test al lado (`<verbo>.test.ts`) y, si escribe, su camino feliz en `<verbo>.example.ts`, que `registry.test.ts` ejecuta para exigir su evento.
- Esquemas de Zod compartidos en `core/src/schemas/`; el router y el CLI los importan, no los repiten.
- Componentes de la web: las piezas comunes en `apps/web/src/components/ui/`; el resto, en `apps/web/src/components/<área>/`.
- Sin barrel files (`index.ts` que reexporta todo) dentro de un paquete; cada paquete expone un solo punto de entrada en `package.json` `exports`.

## 5. Errores y logs

- Los casos de uso lanzan errores de dominio tipados (`NotFound`, `Forbidden`, `Conflict`, `Invalid`, `RateLimited`). Solo `packages/api` los traduce a `TRPCError`; el CLI los traduce a sus códigos de salida ([TRD §10](./TRD.md#10-cli-y-mcp)); el MCP, a `isError` con un mensaje en español.
- Ningún mensaje de error para personas incluye ids internos, SQL ni trazas.
- Logs con pino, en JSON, con `requestId`, `userId`, `via` y `actor_client`. Niveles: `error` (algo falló y alguien debe mirarlo), `warn` (entrada rechazada sospechosa), `info` (arranque, parada, jobs), `debug` (desarrollo).
- Nunca se registran tokens, cookies, contraseñas, la cabecera `Authorization` ni cuerpos de comentarios. pino `redact` lo garantiza y un test lo comprueba.

## 6. Interfaz y accesibilidad

- Los tokens visuales (colores, tipografía, espaciado, movimiento) salen del [sistema de diseño](./DESIGN-SYSTEM.md); en el código solo se usan sus variables CSS, nunca colores sueltos.
- Elementos interactivos reales: `<button>`, `<a href>`, `<input>` con `<label>`. Nunca `onClick` en un `div` (lo vigilan las reglas jsx-a11y).
- Botones de solo icono con `aria-label`. Iconos decorativos con `aria-hidden="true"`.
- Objetivos táctiles con el tamaño mínimo que fija el sistema de diseño.
- Cada página nueva pasa axe sin violaciones en el E2E.

## 7. Lint, formato y hooks

- **Lint:** `bun lint` con `[lint.rules]` en `bunfig.toml`, regla por regla (un comodín `plugin/*` solo admite `"off"`; para activar en bloque se usa `[lint.categories]`). Activas como error, como mínimo: todas las de `jsx_a11y` relevantes, `react/rules-of-hooks`, `react/exhaustive-deps`, `react/jsx-no-literals` (en `apps/web`), las de `nextjs` y las de `typescript` del perfil estricto.
- **Formato:** `bun fmt` con su estilo por defecto (el de Prettier). Ancho de línea 100. No formatea Markdown: la especificación se edita a mano. Se ejecuta desde la raíz del repo: ignora lo que esté en `.gitignore`.
- **Hooks (lefthook):** en `pre-commit`, `bun lint --staged`, `bun fmt --staged` y gitleaks sobre lo preparado. En `commit-msg`, `scripts/check-commit-msg.ts` (§9). En `pre-push`, typecheck y tests de `core`.
- **CI** rechaza el PR si fallan `bun fmt --check`, `bun lint`, el typecheck, cualquier test (de dominio, de scripts o E2E), gitleaks, las comprobaciones de las imágenes o el mensaje de algún commit del PR ([README](../README.md#integración-continua)).
- Si `bun lint` deja de cubrir algo de esta sección, se usa Biome para eso y se anota el porqué en el [TRD](./TRD.md#15-decisiones) (D16).

## 8. Fuente única de cada dato

| Dato | Vive en | Los demás documentos |
|---|---|---|
| Términos del dominio | [CONTEXT.md](../CONTEXT.md) | Usan el término; no lo redefinen. |
| Qué se construye, reglas de producto, fases, criterios y decisiones de producto (`DP`) | [PRD](./PRD.md) | Enlazan la sección o la decisión. |
| Versiones, stack, decisiones técnicas, hipótesis | [TRD](./TRD.md) | Nombran la herramienta sin versión. |
| Reglas de código y de trabajo | Este documento | — |
| Colores, tipografía, espaciado, movimiento, puntos de corte | [DESIGN-SYSTEM](./DESIGN-SYSTEM.md) | Nombran el token, no el valor. |
| Recorridos de pantalla | [FLUJO](./FLUJO.md) | — |
| Ataques que el código debe resistir | [TESTING-ADVERSARIAL](./TESTING-ADVERSARIAL.md) | — |
| Comandos de desarrollo, variables de entorno, despliegue paso a paso | [README](../README.md) | — |
| Cómo trabaja un agente de código en el repo | [AGENTS.md](../AGENTS.md) | — |
| Tareas de cada fase, su orden, la cabecera de su commit, hallazgos pendientes y desvíos | [docs/plan/](./plan/README.md) | Enlazan la tarea por su id (`F1-T06`). |

## 9. Commits, ramas y pull requests

### Un commit por tarea

Cada tarea de los [planes por fase](./plan/README.md) termina en **un commit**, con sus tests (adversariales incluidos) y el código que los hace pasar, después de pasar las comprobaciones y la revisión de Codex que describe el plan. Un commit, un cambio que se puede revertir solo.

### Formato

```
<tipo>(<ámbito>)[!]: <gitmoji> <título>

<cuerpo>

[BREAKING CHANGE: <qué se rompe y cómo migrar>]
Tests: <ids de TESTING-ADVERSARIAL y de comportamiento>
Revisión: Codex (<resultado>)
Refs: <id de la tarea, p. ej. F1-T06>
```

- **Cabecera** ([Conventional Commits](https://www.conventionalcommits.org/)): como mucho 72 caracteres. El gitmoji va después de los dos puntos para que las herramientas de Conventional Commits sigan entendiendo el mensaje. Título en español, en imperativo, en minúscula y sin punto final.
- **Tipos:** `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `style`, `build`, `ci`, `chore`, `revert`.
- **Ámbitos:** `core`, `api`, `web`, `worker`, `cli`, `mcp`, `email`, `db`, `infra`, `ci`, `deps`, `docs`, `repo`. Siempre uno; si un cambio toca varios, el del paquete donde vive la regla.
- **Cuerpo (obligatorio):** qué cambia y por qué, en viñetas, con líneas de hasta 100 caracteres. No describe el diff línea a línea.
- **Pies:** `Tests`, `Revisión` y `Refs` siempre. `BREAKING CHANGE` cuando aplica (abajo).
- **Cambio incompatible:** `!` tras el ámbito, gitmoji 💥 y pie `BREAKING CHANGE:` explicando qué rompe y cómo migrar. Solo se usa cuando cambia un contrato que ya se entregó y del que otros dependen: el protocolo del WebSocket, la salida `--json` o los códigos de salida del CLI, los nombres o parámetros de las tools MCP, las rutas públicas (`/t/<clave>`), las variables de entorno o una migración que no se puede deshacer. Lo interno de una fase no entregada no es incompatible.

### Gitmoji

De [gitmoji.dev](https://gitmoji.dev/), solo los de esta tabla. El script de `commit-msg` compara el emoji ignorando el selector de variación (U+FE0F).

| Tipo | Gitmoji permitidos (por defecto el primero) |
|---|---|
| `feat` | ✨ nueva funcionalidad · 👔 lógica de negocio · 🛂 autenticación, roles y permisos · 🥅 captura de errores · 🗃️ base de datos · 💄 interfaz y estilos · ♿️ accesibilidad · 📱 diseño adaptable · 🚸 experiencia de uso · 💫 animaciones · 🌐 textos e i18n · 💬 textos y literales · 🦺 validación · 🧵 concurrencia · 🩺 salud · 🔊 logs · 🧱 infraestructura · 🏷️ tipos · 🚩 feature flags |
| `fix` | 🐛 error · 🩹 arreglo menor · 🔒️ seguridad o privacidad · 🚑️ arreglo crítico · 🥅 captura de errores · ✏️ erratas · ♿️ accesibilidad |
| `refactor` | ♻️ refactor · 🎨 estructura · 🏗️ arquitectura · 🚚 mover o renombrar · ⚰️ código muerto · 🔥 eliminar código · 🗑️ deprecar |
| `perf` | ⚡️ rendimiento |
| `test` | ✅ tests · 📸 snapshots · 🤡 mocks |
| `docs` | 📝 documentación · 💡 comentarios · 📄 licencia |
| `style` | 🎨 formato · 🚨 avisos de lint |
| `build` | 📦️ build · ➕ añadir dependencia · ➖ quitar dependencia · ⬆️ subir versión · ⬇️ bajar versión · 📌 fijar versión |
| `ci` | 👷 CI · 💚 arreglar CI · 🚀 despliegue |
| `chore` | 🔧 configuración · 🔨 scripts · 🧑‍💻 experiencia de desarrollo · 🙈 `.gitignore` · 🌱 semillas · 🔐 secretos · 🔖 versión · 🎉 inicio del proyecto |
| `revert` | ⏪️ revertir |
| cualquiera con `!` | 💥 cambio incompatible |

### Ejemplo

```
feat(core)!: 💥 cursor de reconexión por seq en lugar de id

- La reconexión pide eventos con seq > since y una ventana de solape (TRD D23).
- El cliente descarta los ids repetidos.

BREAKING CHANGE: el mensaje sub del WebSocket recibe since como seq numérico; los clientes
que envían un UUID reciben resync y deben actualizarse.
Tests: ws.reconnect-out-of-order-commit, ws.since-with-foreign-event-id
Revisión: Codex (2 hallazgos corregidos)
Refs: F1-T21
```

### Ramas y pull requests

- **Ramas permanentes:** `main` es lo desplegable (Coolify despliega desde ella) y `develop` lo integrado. Nadie commitea directo en ninguna de las dos.
- **Ramas de hito:** se trabaja en `fase-N/hito-M` (por ejemplo `fase-1/hito-2`), creada desde `develop`. Al cerrar el hito se fusiona a `develop` y **se borra**.
- **Fusiones sin commit de fusión:** hito → `develop` y `develop` → `main` se fusionan por avance rápido, rebasando antes si hace falta, para que cada tarea conserve su commit con su formato (un commit de fusión no lleva los pies obligatorios). `develop` pasa a `main` al cerrar cada fase, subiendo el mismo commit y no con un PR ([README](../README.md#integración-continua)).
- **Pull requests:** con remoto, cada fusión de hito va por un PR a `develop`, con descripción de qué y por qué, la historia o criterio del PRD que sirve y cómo se probó; se fusiona **con rebase** (sin squash) cuando la CI está en verde. Push y PR solo cuando el autor lo pide; para `/foco-hito` lo hace en su terminal con `scripts/task.sh allow-pr <rama>`, que vale para un PR de esa rama ([plan](./plan/README.md#con-el-workflow)). La primera subida de `main` y `develop`, y cada fusión, las hace el autor. Tras fusionar, `develop` local se pone al día con el remoto antes de crear la rama siguiente.
- **Validación:** el hook `commit-msg` de lefthook ejecuta `scripts/check-commit-msg.ts`, que rechaza un mensaje con tipo, ámbito o gitmoji fuera de estas listas, sin cuerpo, sin los pies obligatorios, o con `!` sin 💥 y sin `BREAKING CHANGE`. La CI repite la comprobación sobre todos los commits del PR.

## 10. Definición de "hecho"

Una tarea está hecha cuando:

1. El comportamiento cumple lo que dice el PRD o el FLUJO para ella.
2. Tiene tests en la capa que corresponde, incluidos los ataques de [TESTING-ADVERSARIAL](./TESTING-ADVERSARIAL.md) que le aplican, y pasan en CI.
3. `bun lint`, `bun fmt --check` y el typecheck pasan.
4. Si toca la interfaz: funciona a 375 px y en escritorio, por teclado, en claro y en oscuro, y axe no da violaciones.
5. Si cambia una decisión técnica, la sección de decisiones del TRD está actualizada; si añade un término, el glosario también.
6. Ningún documento afirma algo que el código no hace.

Una **fase** está hecha cuando además se cumplen los criterios de éxito que el PRD le asigna, con su verificación automatizada en verde.
