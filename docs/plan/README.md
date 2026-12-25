# Plan de implementación

> Cómo se construye Foco tarea a tarea. Qué se construye está en el [PRD](../PRD.md); cómo, en el [TRD](../TRD.md); el formato de cada commit, en [ESTANDARES §9](../ESTANDARES.md#9-commits-ramas-y-pull-requests); los ataques, en [TESTING-ADVERSARIAL](../TESTING-ADVERSARIAL.md). Un plan es ejecución, no norma: si contradice al PRD, gana el PRD; en lo técnico, el TRD.

| Archivo | Fase | Cierra |
|---|---|---|
| [fase-0.md](./fase-0.md) | F0 · Fundaciones | Registro, invitación y despliegue |
| [fase-1.md](./fase-1.md) | F1 · Tareas y Kanban en tiempo real | C1, C4 y C5 |
| [fase-2.md](./fase-2.md) | F2 · Foco, CLI y MCP | C2, C3 y C6 |
| [fase-3.md](./fase-3.md) | F3 · Colaboración | Historia H4 |
| [fase-4.md](./fase-4.md) | F4 · Profundidad | Alcance completo |

Los criterios `C1`–`C6` están en [PRD §19.1](../PRD.md#191-criterios-de-éxito). F5 no tiene plan: se decide al cerrar F4 ([PRD §4](../PRD.md#4-fases-de-entrega)).

## Reglas

1. **Una tarea, un commit.** Cada tarea (`F1-T06`) termina en exactamente un commit con su código, sus tests y la marca `[x]` en su plan. Si al hacerla crece, se parte en `F1-T06a` y `F1-T06b` **antes** de commitear, y se anota en el plan. Si falta una tarea, se añade con letra tras la que le precede (`F1-T18b`), sin renumerar las demás.
2. **Tests adversariales primero.** Toda tarea lista los ids de [TESTING-ADVERSARIAL](../TESTING-ADVERSARIAL.md) que debe dejar en verde. Se escriben antes que el código y se ven fallar. Un id que no existe en el catálogo se añade allí en la misma tarea.
3. **Revisión de Codex antes de cada commit.** Ningún commit sin pasar por `codex review --uncommitted` con el criterio del paso 5.
4. **Orden.** Las tareas de una fase van en orden salvo que su campo *Depende de* permita otra cosa. No se empieza una fase sin cerrar la anterior ([TESTING-ADVERSARIAL §5](../TESTING-ADVERSARIAL.md#5-criterio-de-salida-por-fase)).
5. **Ramas.** `main` es lo desplegable y `develop` lo integrado. Cada hito se trabaja en `fase-N/hito-M`, creada desde `develop`; al cerrar el hito se fusiona a `develop` y la rama se borra. Al cerrar una fase, `develop` se fusiona a `main`. Detalle en [ESTANDARES §9](../ESTANDARES.md#ramas-y-pull-requests).
6. **Push y PR solo con permiso del autor.** Pedir que se ejecute una tarea del plan autoriza su commit local; subirlo o abrir el PR se pide aparte, o se autoriza para el workflow con `scripts/task.sh allow-pr <rama>` ([abajo](#con-el-workflow)).
7. **Desvíos antes de implementarlos.** Si algo no puede hacerse como dicen el PRD, el TRD o el plan, se anota en el §9 del plan antes de hacerlo distinto. Si toca una regla de producto, se pregunta al autor.

## Preparación (una vez, en F0-T01)

- **Codex CLI corre en el equipo del autor** (WSL), no en el contenedor: es una herramienta del autor, no del proyecto, y ahí su sandbox funciona (dentro del contenedor no puede crear namespaces). Su sesión y configuración viven en `~/.codex`, nunca en el repo. Se inicia sesión una vez con `codex login`.
- **Identidad de git en el clon:** el contenedor no ve el `~/.gitconfig` del equipo, así que se copia al repo una vez, desde el equipo: `git config user.name "$(git config --global user.name)"` y lo mismo con `user.email`.
- **Todo lo demás, dentro del contenedor `dev`** ([README](../../README.md#desarrollo-local)): tests, lint, gitleaks y los commits, para que los hooks usen el Bun del contenedor.
- **Hooks:** desde F0-T03, que crea `lefthook.yml`, `bunx lefthook install` (en el contenedor) deja activos los de `pre-commit` y `commit-msg`. El commit de F0-T01 no pasa por hooks.
- **Aviso de privacidad:** `codex review` envía el diff a OpenAI. Nunca debe haber secretos en el árbol de trabajo; gitleaks lo vigila (`repo.no-secrets-in-history`).

## Ciclo de una tarea

Se ejecuta completo para cada tarea. Todos los comandos corren en el contenedor `dev`, desde `/workspace`, salvo la revisión de Codex (paso 5), que corre en el equipo del autor desde la raíz del repo.

1. **Leer.** La tarea en su plan, las secciones del PRD, TRD y FLUJO que cita, los tests que lista y las filas de §4 de su plan que la nombran.
2. **Rojo.** Escribir primero los tests adversariales de la tarea y los de comportamiento. Ejecutarlos y comprobar que fallan por la razón esperada:
   ```bash
   bun test --timeout 30000 <archivos de la tarea>
   ```
3. **Verde.** Implementar lo mínimo que los hace pasar, respetando ESTANDARES §1.
4. **Comprobaciones.** Todas deben pasar:
   ```bash
   bash scripts/check-secrets.sh && bash scripts/check-secrets.test.sh
   bun fmt --check && bun lint && bun run typecheck && bun run test
   # si la tarea cambia algo de apps/ o packages/ que no sea solo un test, desde el equipo (fuera de dev):
   docker compose -f compose.dev.yml --profile e2e run --build --rm e2e
   ```
   Las tareas de arranque ejecutan solo lo que ya existe: F0-T01, `scripts/check-dev-container.sh`, `scripts/check-secrets.sh` y `scripts/check-secrets.test.sh`; F0-T02 crea los comandos de Bun y desde ahí se exigen; F0-T03 activa los hooks.
5. **Revisión de Codex.** Solo si `scripts/check-secrets.sh` acaba de pasar en el paso 4: Codex envía el diff a OpenAI y ningún secreto debe salir del equipo.
   ```bash
   # en el equipo del autor, no en el contenedor
   # Sin tubería: así el código de salida es el de Codex, y si falla no se sigue.
   TAREA=F0-T05   # la tarea en curso
   mkdir -p .reviews && codex review --uncommitted > ".reviews/$TAREA.md" 2>&1 && tail -n 60 ".reviews/$TAREA.md"
   ```
   (`.reviews/` está en `.gitignore`.) **Criterio de corte:**
   - **P0 y P1** (bloqueante; seguridad o permisos, pérdida de datos, test que no prueba lo que dice, violación de ESTANDARES §1): se corrigen siempre, con su test, y se repite la revisión desde el paso 4.
   - **P2 y P3**, en una ronda sin P0 ni P1: no bloquean. Se corrigen si es inmediato (y entonces hay otra ronda) o se anotan en el §4 del plan, en la fila de la tarea que toca esa zona, y se mencionan en el cuerpo del commit.
   - Se commitea con la primera ronda que no trae P0 ni P1. Si un hallazgo descubre un ataque que el catálogo no tenía, se añade como test (rojo, luego verde) antes de seguir. Si Codex no está disponible, **no se commitea**: la tarea espera.
6. **Marcar.** Cambiar `- [ ]` por `- [x]` en la tarea dentro de su plan.
7. **Commit.** Con el formato de ESTANDARES §9. La cabecera es la que propone la tarea; el cuerpo se escribe con lo que de verdad se hizo:
   ```bash
   # en el contenedor dev; el mensaje se escribe antes en .git/<tarea>.msg
   TAREA=F0-T05   # la tarea en curso
   git add -A
   git commit -F ".git/$TAREA.msg" && rm ".git/$TAREA.msg"
   ```
   El hook `commit-msg` valida tipo, ámbito, gitmoji, cuerpo y pies. El pie `Revisión` dice el resultado real, por ejemplo `Codex (sin hallazgos)` o `Codex (3 rondas; última sin P0 ni P1, 1 P2 anotado en el plan)`.

### Con el workflow

`/orquestar` decide quién hace cada trabajo; en Claude Code, `/foco-hito` recorre este ciclo en la rama del hito, con el árbol limpio y `dev` levantado. Está en `.claude/workflows/foco-hito.js` y usa los dos agentes de `.claude/agents/`: `Explore` (Haiku) lee y `coder` (Sonnet) escribe. Quien escribe los tests en rojo no es quien escribe el código.

| Orden | Qué hace |
|---|---|
| `/foco-hito` | La siguiente tarea pendiente del hito, hasta su commit local |
| `/foco-hito {"todas":true}` | Todas las pendientes del hito, en orden |
| `/foco-hito {"todas":true,"tope":200000}` | Lo mismo, y se detiene si una tarea pasa de esos tokens de salida |
| `/foco-hito {"nota":"…"}` | Además, da a los agentes esa indicación: por ejemplo, una decisión técnica ya tomada |
| `/foco-hito {"pr":true}` | Lo anterior y, con el hito cerrado, sube su rama, abre el PR a `develop` y espera a la CI. No fusiona. Antes, el autor ejecuta en su terminal `scripts/task.sh allow-pr <rama>`; vale una vez y ningún agente puede hacerlo |

Se detiene y lo cuenta, sin commitear, si hay una duda de producto, la tarea necesita al autor, los tests no fallan por la razón esperada o se han debilitado, las comprobaciones siguen en rojo, Codex no está disponible quedan P0 o P1 tras cuatro rondas o Codex repite los mismos dos veces seguidas. Al acabar da los tokens de salida de cada tarea.

Lo que un agente diga no basta: los pasos 4, 5 y 7 pasan por `scripts/task.sh`, que guarda sobre qué contenido pasaron las comprobaciones y Codex y no commitea otro. Sirve igual sin el workflow; `check` reparte los tests en paralelo y `stop` para lo que siga corriendo.

- **Vigilador** (`scripts/agent-guard.sh`, hook en `.claude/settings.json`): mira cada orden de los dos agentes antes de ejecutarla y bloquea los atajos (commit o push directos, saltarse hooks, herramientas en el equipo, cambiar la propia puerta). No usa ningún modelo y de la sesión principal solo bloquea darse permiso para el PR. Necesita `jq` en el equipo; la imagen `dev` ya lo lleva.
- **Cerebro** ([lecciones.md](./lecciones.md)): lo que ya costó una ronda. `Explore` lo lee en cada tarea y pasa solo lo que aplica; al commitear se añade, si acaso, una lección.

## Formato de un plan

Cada `fase-N.md` tiene estas secciones, en este orden:

| Sección | Contiene |
|---|---|
| Cabecera | Frontmatter (`scope`, `tipo`, `prd`), fase, hitos, estado, fecha, fuente normativa (secciones del PRD) y documentos vinculantes. |
| §0. Cómo se usa | Lo propio de la fase; el ciclo general está aquí. |
| §1. Prerrequisitos | Lo que debe existir antes de la primera tarea, con su casilla. |
| §2. Decisiones ya cerradas | Las decisiones del PRD (`DP`) y del TRD (`D`) que el plan aplica, con su referencia. |
| §3. Hitos | Tabla de hitos con su rama; por hito, su objetivo, sus tareas y su «Listo cuando». |
| §4. Hallazgos conocidos | Hipótesis del [TRD §16](../TRD.md#16-hipótesis-por-verificar) que se verifican en la fase y pendientes que dejaron las revisiones de Codex, cada uno con la tarea que lo resuelve. |
| §5. Checklist de salida | Lo que debe estar hecho para cerrar la fase. |
| §6. Revisión de seguridad | Cada control de la fase con la norma que lo exige y el test que lo sostiene. Se marca verificada en la tarea de cierre. |
| §9. Desvíos | Lo que se hizo distinto de lo escrito, registrado antes de hacerlo. |

Cada tarea:

```markdown
#### F1-T06 · Título corto
- [ ] Hecha
- **Depende de:** tareas previas, si no es la anterior.
- **Hace:** qué se construye y dónde, con enlaces a la especificación.
- **Tests primero:** ids del catálogo adversarial + tests de comportamiento.
- **Commit:** `feat(core): ✨ título en imperativo`
```

La cabecera del commit es la propuesta; el cuerpo y los pies se escriben al commitear (paso 7).

## Cierre de un hito y de una fase

- **Hito:** todas sus tareas marcadas y su «Listo cuando» cumplido; CI en verde en la rama (hasta que F0-T20 crea la CI, el paso 4 completo en el contenedor sobre la punta de la rama). Se fusiona a `develop` sin commit de fusión (avance rápido, rebasando antes si hace falta) para que cada tarea conserve su commit, y la rama se borra. Con remoto, la fusión va por PR y el PR se abre solo si el autor lo pide ([ESTANDARES §9](../ESTANDARES.md#ramas-y-pull-requests)).
- **Fase:** la última tarea de cada plan es el cierre: verifica los criterios del PRD que cierra la fase, todos los tests con fase igual o anterior en verde, la checklist de §5, la revisión de seguridad de §6 y una sesión de ataque manual cuyos hallazgos entran al catálogo como tests. En su mismo commit marca §5, §6 y la casilla de la fase en [PRD §22](../PRD.md#22-checklist-de-salida). Después, como cualquier hito, su rama se fusiona a `develop`, y entonces `develop` se fusiona a `main` por avance rápido, de modo que ese commit llega a las dos ramas sin commitear en ninguna directamente.
