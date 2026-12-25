# Foco

Gestor de proyectos y tareas con **Kanban en tiempo real**, **Pomodoro ligado a tareas** y un **CLI y servidor MCP** para operar el tablero desde la terminal o desde un asistente de IA, con claves de tarea dictables como `FOC-42`.

> **Estado: en desarrollo.** Funcionan las cuentas, los workspaces con invitaciones y roles, y el tablero Kanban en tiempo real, en escritorio y móvil (fases 0 y 1 del [plan](docs/plan/README.md)); y las sesiones de foco con estadísticas, los tokens personales, el CLI `foco` y su servidor MCP (fase 2). Todavía no está el primer despliegue en producción, y no hay ninguna release con los binarios. El stack y sus decisiones, en el [TRD](docs/TRD.md).

## Documentos

| Documento | Para qué |
|---|---|
| [CONTEXT.md](CONTEXT.md) | Glosario: qué significa cada término y cuál evitar |
| [docs/PRD.md](docs/PRD.md) | Qué se construye, para quién, fases y criterios de éxito |
| [docs/TRD.md](docs/TRD.md) | Cómo: arquitectura, stack y versiones, datos, permisos, decisiones |
| [docs/FLUJO.md](docs/FLUJO.md) | Recorridos de usuario pantalla a pantalla |
| [docs/DESIGN-SYSTEM.md](docs/DESIGN-SYSTEM.md) | Colores, tipografía, componentes, accesibilidad |
| [docs/ESTANDARES.md](docs/ESTANDARES.md) | Reglas de código, commits y definición de "hecho" |
| [docs/TESTING-ADVERSARIAL.md](docs/TESTING-ADVERSARIAL.md) | Ataques que el código debe resistir y su test |
| [docs/plan/](docs/plan/README.md) | Plan de implementación: tareas por fase, una por commit |
| [AGENTS.md](AGENTS.md) · [CLAUDE.md](CLAUDE.md) | Instrucciones para agentes de código |

Pantallas dibujadas: [lienzo de flujo de pantallas](https://claude.ai/artifact/PwNEDGTiPXFC1YzYbwkfrr).

## Arquitectura

```mermaid
flowchart LR
  subgraph Clientes
    B[Navegador]
    C[foco CLI]
    M[foco mcp ← Claude]
  end
  subgraph Coolify
    W[web · Next.js en Node]
    K[worker · Bun]
    P[(Postgres)]
  end
  B -- HTTP tRPC --> W
  C -- HTTP tRPC + token --> W
  M -- HTTP tRPC + token --> W
  B -- WebSocket /ws --> K
  C -- WebSocket board watch --> K
  W -- transacción + evento --> P
  P -- LISTEN/NOTIFY --> K
  K -- jobs pg-boss --> P
```

Toda regla de negocio y todo permiso viven en `packages/core`; web, worker, CLI y MCP son clientes delgados. Detalle en el [TRD](docs/TRD.md).

## Desarrollo local

Solo hace falta **Docker Engine 28 o superior** (con Compose): las versiones anteriores pueden exponer a la red local los puertos publicados en `127.0.0.1`, y por ellos se ve el buzón de desarrollo. Bun, Node y Postgres corren dentro de los contenedores; no se instala nada en el equipo. El contenedor trabaja como `node` (uid 1000) sobre el repo montado, así que el clon debe pertenecer a un usuario con uid 1000 (el usuario por defecto de WSL y de la mayoría de instalaciones de Linux); con otro uid, el contenedor no puede escribir en el repo. Se requiere Docker en modo normal (con root en el daemon) y sin `userns-remap`: en modo *rootless* o con remapeo, el uid 1000 del contenedor no es el 1000 del equipo y aparecen errores de permisos. Cada clon es un proyecto de Compose distinto (toma el nombre de su carpeta); Compose normaliza ese nombre (minúsculas, sin puntos ni otros signos: `foco.dev` y `focodev` dan el mismo proyecto), así que dos clones cuyo nombre normalizado coincida necesitan `COMPOSE_PROJECT_NAME` distinto; compruébalo con `docker compose -f compose.dev.yml config | head -1`.

```bash
# 1. Levantar el entorno (contenedor dev + Postgres)
docker compose -f compose.dev.yml up -d --build

# 2. Entrar al contenedor de desarrollo (usuario node, uid 1000)
docker compose -f compose.dev.yml exec dev bash

# 3. Dentro del contenedor (desde la fase 0)
cp .env.example .env          # valores de desarrollo; ninguno requiere cuentas externas
bun install
bun run db:migrate
bun run db:seed               # cuenta demo y workspace FOC con proyectos y tareas de ejemplo
bun run dev                   # web en :3000 y worker en :3001
```

Abre `http://localhost:3000`. La semilla deja la cuenta `demo@foco.localhost` con la contraseña `foco-demo-tablero-azul`, ya verificada y owner de `FOC`, con proyectos y tareas de ejemplo (si `FOC` ya tiene algún proyecto, no añade nada); solo corre contra una base y una web locales, con un entorno que no sea `production` y sobre el Postgres de `compose.dev.yml`, que arranca con `cluster_name=foco-dev` ([TRD D40](docs/TRD.md#15-decisiones)). Sin `RESEND_API_KEY` (o siempre, con `FOCO_ENV=test`), los emails (verificación, invitaciones) no se envían: quedan en el buzón local de desarrollo en `http://localhost:3000/dev/buzon`. La ruta y la obligación dependen del entorno efectivo (`FOCO_ENV`, [TRD D30](docs/TRD.md#15-decisiones)), no del tipo de build: con `production`, la ruta da 404 y `RESEND_API_KEY` es obligatoria.

Comprobación del criterio "en menos de 10 minutos" ([PRD §19.1](docs/PRD.md#191-criterios-de-éxito), criterio C5, que se cierra en F1):

- [ ] Clonar y levantar con los pasos de arriba sin errores.
- [ ] Registrarse con `dev@foco.localhost` (solo valen los emails de `FOCO_SIGNUP_EMAILS`, en `.env`) y verificar el email desde el buzón local, `http://localhost:3000/dev/buzon`.
- [ ] Crear un workspace y una tarea, y verla moverse en vivo en una segunda ventana.

## Comandos

Todos se ejecutan dentro del contenedor `dev`, desde la raíz del repo.

| Comando | Qué hace |
|---|---|
| `bun run dev` | Web y worker en modo desarrollo |
| `bun run build` | Build de producción de la web. El worker no se compila: Bun ejecuta su TypeScript |
| `bun run typecheck` | TypeScript en todo el monorepo |
| `bun lint` | Lint (accesibilidad, hooks, Next, texto literal) |
| `bun fmt` · `bun fmt --check` | Formatear · comprobar formato |
| `bun run test` | Tests de todo el monorepo: dominio, API, worker, CLI, web y scripts (con `--timeout 30000` por PGlite; `bunfig.toml` no admite ese ajuste) |
| `docker compose -f compose.dev.yml --profile e2e run --build --rm e2e` | E2E, lanzados **desde el equipo** (no desde `dev`): el servicio `e2e` (Playwright + Bun) ejecuta `bun run test:e2e`, que crea una base efímera, construye la web y el binario `foco`, la arranca con `FOCO_ENV=test` y con `FOCO_ENV=production` y corre Playwright contra ellas ([TRD D35](docs/TRD.md#15-decisiones)) |
| `bun run db:generate` · `bun run db:migrate` | Generar y aplicar migraciones de Drizzle |
| `bun run db:auth-schema` | Regenera las tablas de Better Auth en `packages/core/src/db/schema/auth.generated.ts` (ignorado por git) para trasladar a mano a `auth.ts` lo que cambie |
| `bun run db:seed` | Cuenta demo y workspace `FOC` con ejemplos (se niega en producción o contra una base o web no locales) |
| `bun run cli:build` | Binario `foco` para el sistema actual en `dist/foco` |
| `scripts/smoke-cli.sh <binario> <tablero>` | Trabajo de un día desde la terminal contra la instalación de `FOCO_URL`, con el token de `FOCO_TOKEN` (`read`, `write` y `pomodoro`): entra, crea una tarea, la mueve, le dedica un foco y la envía a la papelera. Lo ejecutan los E2E, y sirve para probar un despliegue |
| `bun run check-contrast` | Verifica los pares de color del sistema de diseño |
| `scripts/ci.sh <comprobación>` | Una comprobación de la CI tal como la corre GitHub Actions, **desde el equipo** (necesita Docker): `prepare` primero; luego `format`, `lint`, `typecheck`, `test`, `scripts`, `secrets`, `audit`, `e2e`, `images` o `commits` (con `CI_BASE`) |
| `scripts/task.sh <paso> [tarea o rama]` | La puerta del [ciclo de una tarea](docs/plan/README.md#con-el-workflow), **desde el equipo**: `status`, `red`, `tests-changed`, `check`, `e2e`, `review`, `commit`, `allow-pr`, `pr`, `ci` y `stop`. Si sale con 75, sigue en marcha: se repite la misma orden |
| `scripts/ci.test.sh` | Prueba la CI en un clon completo en `.ci-test/`, **desde el equipo**: todas pasan en limpio y cada una falla con un fallo plantado de su tipo (lento) |
| `scripts/restore.test.sh` | `ops.restore-roundtrip`, **desde el equipo** (necesita Docker): copia la base y los adjuntos de una instalación de prueba, los cambia o los borra, y comprueba que `scripts/restore.sh` los deja idénticos a la copia; con una copia rota no cambia nada |
| `scripts/check-images.sh` | Construye las imágenes de producción y arranca `compose.coolify.yml` con un Postgres de prueba, **desde el equipo** (necesita Docker): usuario sin privilegios, sin `.env` ni herramientas de compilación, salida con 1 si falta una variable, `migrate` antes de web y worker y `/api/health` en 200 |

Los hooks de git (lefthook) ejecutan `bun lint --staged` y `bun fmt --staged` antes de cada commit.

## CLI y MCP

![Un tablero en la terminal que cambia mientras otra terminal y Claude Code crean y mueven tareas](docs/demo.svg)

_Grabado contra una instancia de prueba, con las esperas recortadas._

**Instalar.** Un solo archivo, sin nada más. Cada [release](https://github.com/alinaresp/focus/releases) lleva el de Linux (`foco-linux-x64`), macOS con Apple Silicon (`foco-macos-arm64`) y Windows (`foco-windows-x64.exe`), sin firmar, así que el sistema puede pedir confirmación la primera vez. Mientras no haya ninguna release, el del sistema actual sale de `bun run cli:build`, en `dist/foco`.

```bash
# En Linux; en macOS, foco-macos-arm64. ~/.local/bin tiene que estar en el PATH.
mkdir -p ~/.local/bin
curl -fLo ~/.local/bin/foco https://github.com/alinaresp/focus/releases/latest/download/foco-linux-x64
chmod +x ~/.local/bin/foco
```

**Usar.** El token se crea en la web, en Ajustes › Tokens, con los scopes que haga falta: `read`, `write` y `pomodoro`.

```bash
foco auth login --url https://foco.ejemplo.com   # pide el token sin enseñarlo
foco workspace use FOC
foco task list --mine --due today
foco task move FOC-42 --to Hecho
foco pomodoro start --task FOC-42 --wait
foco board watch Desarrollo
```

`board watch` necesita que la web y `/ws` estén en el mismo origen, como en producción; en desarrollo, con puertos distintos, no conecta. Los demás, fuera de una terminal, contestan en JSON; `board watch` solo dibuja en una: para leer un tablero desde un script está `foco board show Desarrollo --json`.

**Conectar un asistente.** `foco mcp` es un servidor MCP por stdio que usa la sesión de `foco auth login`:

```bash
claude mcp add foco -- foco mcp       # Claude Code; en otro cliente, la orden `foco` con el argumento `mcp`
```

El asistente trabaja con tu cuenta y hasta donde llegue el scope del token: con uno de solo `read`, mira y no toca. No puede purgar, archivar, administrar ni crear tokens. Lo que escriben las personas le llega marcado como datos, pero revisa lo que hace como harías con quien usara tu cuenta. Comandos y tools, uno a uno, en el [TRD §10](docs/TRD.md#10-cli-y-mcp).

## Variables de entorno

Lista única. Se validan al arrancar: si falta una obligatoria, el servicio no abre el puerto y dice cuál falta.

| Variable | Servicio | Obligatoria | Descripción |
|---|---|---|---|
| `DATABASE_URL` | web, worker, migrate | Sí | Conexión a Postgres |
| `APP_URL` | web, worker | Sí | URL pública (`https://foco.ejemplo.com`); también el `Origin` permitido en el WebSocket |
| `BETTER_AUTH_SECRET` | web, worker | Sí | Secreto de sesiones (32 bytes aleatorios o más) |
| `EMAIL_FROM` | web, worker | Sí | Remitente de los emails |
| `FOCO_ENV` | web, worker | No | `development`, `test` o `production`. Si falta: `production` con `NODE_ENV=production`, si no `development`. Solo fuera de `production` existe el buzón local (TRD D30) |
| `RESEND_API_KEY` | web, worker | En producción | Sin ella en `development`, emails al buzón local; con `FOCO_ENV=test` se ignora y van siempre al buzón (TRD D32) |
| `FOCO_SIGNUP_EMAILS` | web | Sí | Emails, separados por comas, que pueden registrarse sin invitación y crear workspaces |
| `WORKER_PORT` | worker | No | Puerto del worker (3001) |
| `WS_PATH` | worker | No | Ruta del WebSocket (`/ws`). El worker lo acepta además en `/`, que es como llega si el proxy recorta el prefijo |
| `WORKER_URL` | web | No | URL interna del worker para la salud agregada de `/api/health` (`http://localhost:3001`; en Coolify, `http://worker:3001`) |
| `WS_PUBLIC_URL` | web | No | URL del WebSocket que usa el navegador. Por defecto, `/ws` en el mismo origen (como en Coolify); en desarrollo, `ws://localhost:3001/ws`, porque web y worker escuchan en puertos distintos y Next no reenvía WebSockets |
| `ATTACHMENTS_DIR` | web, worker | No | Directorio de adjuntos (`/data/attachments`). Los adjuntos llegan en F3; hasta entonces está vacío |
| `ATTACHMENTS_QUOTA_MB` | web | No | Cuota por workspace (2048), desde F3 |
| `LOG_LEVEL` | todos | No | `info` por defecto |

Para el CLI (en el equipo de quien lo usa): `FOCO_URL`, `FOCO_TOKEN` y `FOCO_WORKSPACE` sustituyen la configuración guardada por `foco auth login` y `foco workspace use`. El token guardado solo se envía a la dirección con la que se guardó: con otra `FOCO_URL` hace falta también `FOCO_TOKEN`. La dirección debe ser `https://`, salvo en el propio equipo.

## Integración continua

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) corre en cada PR y en cada push a `develop` y `main`. Tiene un job por comprobación: `format`, `lint`, `typecheck`, `test`, `scripts`, `secrets` (historial completo), `audit` (los paquetes instalados contra los avisos de seguridad), `e2e`, `images` (con la restauración de ida y vuelta) y, en los PR, `commits` (el mensaje de cada commit del PR). Cada job llama a `scripts/ci.sh` sobre el mismo contenedor `dev` que en local. Si falla `e2e`, deja sus trazas en el artefacto `trazas-e2e`, que se abren con `playwright show-trace`.

`audit` puede fallar sin que el PR tenga la culpa: basta con que se publique un aviso alto o crítico. Se arregla subiendo el paquete o, si no nos alcanza, añadiéndolo con su motivo a la lista de `scripts/ci.sh`. [Dependabot](.github/dependabot.yml) avisa una vez al mes de las versiones nuevas de paquetes, actions e imágenes base; sus PR no se fusionan: la subida se hace como una tarea más.

Para que un fallo bloquee la fusión, en GitHub: **Settings › Branches**, una regla para `develop` y otra para `main` con **Require status checks to pass**, **Require branches to be up to date before merging** (un PR se prueba contra la base actual, no contra la que tenía) y esos diez checks y los tres `binario (…)` marcados como obligatorios. Sin **Require a pull request before merging** en la de `main`, por lo que sigue.

**De `develop` a `main`**, al cerrar una fase, no se pasa con un PR: «Rebase and merge» crea commits nuevos aunque baste un avance rápido, y las dos ramas dejarían de compartir historia. Se sube el mismo commit, con los checks de `develop` ya en verde:

```sh
git fetch origin && git push origin origin/develop:main
```

Según la documentación de GitHub, una rama protegida admite ese push si el commit ya tiene superados sus checks obligatorios, y uno omitido (`commits`, que solo corre en los PR) cuenta como superado. Está sin comprobar en este repo hasta el cierre de la primera fase.

[`.github/workflows/binaries.yml`](.github/workflows/binaries.yml) compila `foco` y prueba el binario en Linux, macOS y Windows, sin el contenedor `dev` ([TRD D84](docs/TRD.md#15-decisiones)), en cada PR, en cada push a `develop` y al publicar una release, a la que adjunta los tres con la [licencia](LICENSE) después de buscar secretos en ellos.

## Despliegue en Coolify

1. En Coolify, crea un recurso **PostgreSQL** con la versión que fija el [TRD §4](docs/TRD.md#4-stack-y-versiones) y copia su URL interna.
2. Crea una aplicación **Docker Compose** desde el repositorio de GitHub, rama `main`, archivo `compose.coolify.yml`. El primer despliegue (F0-T22) se hace desde la rama del hito, porque `main` aún no tiene ese archivo; al cerrar F0 y fusionar a `main`, se cambia la rama a `main` y se vuelve a comprobar `/api/health`.
3. En **Advanced › Docker compose › Predefined network**, activa **Connect to predefined network**: sin ella, la aplicación tiene su propia red y no alcanza el recurso Postgres. Coolify puede entonces poner prefijo a los nombres de los servicios; `WORKER_URL` usa `SERVICE_NAME_WORKER`, que Coolify define.
4. Define las variables obligatorias de la tabla anterior en la aplicación.
5. Asigna el dominio al servicio `web` (`/`) y el mismo dominio con `/ws` al servicio `worker`. Coolify recorta el prefijo por defecto antes de pasar la petición; da igual, porque el worker acepta las dos formas ([TRD §13](docs/TRD.md#13-despliegue)).
6. Activa el despliegue automático en cada push.
7. Primer despliegue: el servicio `migrate` aplica las migraciones y termina; `web` y `worker` esperan a que termine bien (hipótesis H10 del TRD: comprobada en Docker Compose con `scripts/check-images.sh`; en Coolify se verifica en el primer despliegue, F0-T22). `migrate` lleva `exclude_from_hc`, que Coolify entiende y Docker Compose no: no cuenta para la salud de la aplicación.
8. Comprueba `https://<dominio>/api/health`: debe responder 200 con base y worker activos.

Coolify vigila `/api/health?scope=self` en la web y `/health` en el worker. Según su documentación, a un contenedor enfermo su proxy deja de mandarle tráfico: con un solo contenedor por servicio, quien entra ve «No available server» o un 404 del proxy hasta que se recupere. **Nadie lo reinicia por estar enfermo**: `restart: unless-stopped` solo actúa si el proceso termina. Si no se recupera solo, mira sus logs y reinícialo a mano en Coolify. Y cada despliegue corta el servicio unos segundos: Coolify no hace actualizaciones graduales con Docker Compose.

## Copias de seguridad

Las dos copias quedan en el servidor, así que si se pierde el servidor se pierden con él. Para tenerlas también fuera:

- **La de la base:** crea en Coolify un almacenamiento compatible con S3 (**Storage › New storage**; el bucket ya tiene que existir) y, en la copia programada, **S3 storage › Enable S3** con ese destino. Tiene su propia retención, aparte de la local.
- **La de adjuntos:** Coolify también copia fuera los volúmenes de una aplicación, pero su documentación no dice si vale para las de Docker Compose. Si no lo ofrece, tráela desde otro equipo con una tarea diaria: `rsync -a <servidor>:<ruta del volumen attachment-backups>/ <carpeta>/`.

Cómo se hace cada una en el servidor:

- **Base:** en el recurso Postgres, **Backups**: copia programada diaria (`0 3 * * *`) con **Days to keep** en 7. Coolify usa `pg_dump --format=custom` y deja el archivo bajo `/data/coolify/backups`; la ruta exacta de cada copia está en **Executions › Backup path**.
- **Adjuntos:** después de la de la base (TRD D41), en la aplicación, **Scheduled Tasks**: tarea diaria (`30 3 * * *`) en el contenedor `worker` con el comando `apps/worker/scripts/backup-attachments.sh`. Borra las de más de 7 días y empaqueta el volumen `attachments` en `attachments-<inicio UTC>-<fin UTC>.tar.gz` dentro del volumen `attachment-backups`. En el servidor, `docker volume ls | grep attachment-backups` da el nombre del volumen y `docker volume inspect` su ruta.
- **Restaurar:** primero, en Coolify, desactiva el despliegue automático de la aplicación y espera a que no haya ningún despliegue en curso: uno que empezara durante la restauración arrancaría web y worker nuevos sobre datos a medias. Después, en el servidor, desde un clon del repo:

  ```sh
  FOCO_NETWORK=coolify \
  FOCO_ATTACHMENTS_VOLUME='<volumen attachments de la aplicación>' \
  FOCO_WEB='<contenedor web>' FOCO_WORKER='<contenedor worker>' \
  scripts/restore.sh <copia-de-base.dmp> <copia-de-adjuntos.tar.gz>
  ```

  La base es la del `DATABASE_URL` de web y worker (deben coincidir y llevar la contraseña antes de `@`, no como parámetro). Las dos copias deben formar pareja: la de adjuntos empieza después de la de base y termina menos de 24 h después (TRD D41); si falta la de adjuntos de ese día, usa una pareja anterior. `FOCO_NETWORK` es la red predefinida de Coolify (paso 3 del despliegue); `docker ps` da los nombres de los contenedores, que Coolify termina con el identificador de la aplicación. Antes de tocar nada, el script lee las dos copias y comprueba que web y worker montan ese volumen. Después detiene web y worker, extrae los adjuntos aparte, deja la base como en la copia en una sola transacción (borra también lo creado después, como tablas de una migración posterior), sustituye los adjuntos, aplica las migraciones de la versión desplegada con la imagen del worker y vuelve a arrancar web y worker. Antes de borrar nada, comprueba que psql y la aplicación (node-postgres) llegan a la misma base con esa URL. La contraseña de la URL no aparece en ninguna línea de órdenes. Al terminar, vuelve a activar el despliegue automático. Si falla con ellos parados, quedan parados y lo dice (con la salida de migrate si fallaron las migraciones): revisa y repítelo. Dos restauraciones del mismo volumen no corren a la vez. `pg_restore` sale de la imagen `postgres:19` (`FOCO_PG_IMAGE`), la versión del servidor. Se prueba con `scripts/restore.test.sh` en cada CI, y en el servidor al cerrar la fase 0 y después una vez por fase.

## Licencia

[MIT](LICENSE).
