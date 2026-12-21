# Plan de implementación

> Cómo se construye Foco tarea a tarea. Qué se construye está en el [PRD](../PRD.md); cómo, en el [TRD](../TRD.md); el formato de cada commit, en [ESTANDARES §9](../ESTANDARES.md#9-commits-ramas-y-pull-requests); los ataques, en [TESTING-ADVERSARIAL](../TESTING-ADVERSARIAL.md).

| Archivo | Fase | Cierra |
|---|---|---|
| [fase-0.md](./fase-0.md) | F0 · Fundaciones | Registro, invitación y despliegue |
| [fase-1.md](./fase-1.md) | F1 · Tareas y Kanban en tiempo real | Criterios 1, 4 y 5 |
| [fase-2.md](./fase-2.md) | F2 · Foco, CLI y MCP | Criterios 2, 3 y 6 |
| [fase-3.md](./fase-3.md) | F3 · Colaboración | Historia H4 |
| [fase-4.md](./fase-4.md) | F4 · Profundidad | Alcance completo |

F5 no tiene plan: se decide al cerrar F4 ([PRD §8](../PRD.md#8-fases-de-entrega)).

## Reglas

1. **Una tarea, un commit.** Cada tarea (`F1-T06`) termina en exactamente un commit con su código, sus tests y la marca ✅ en su plan. Si al hacerla crece, se parte en `F1-T06a` y `F1-T06b` **antes** de commitear, y se anota en el plan.
2. **Tests adversariales primero.** Toda tarea lista los ids de [TESTING-ADVERSARIAL](../TESTING-ADVERSARIAL.md) que debe dejar en verde. Se escriben antes que el código y se ven fallar. Un id que no existe en el catálogo se añade allí en la misma tarea.
3. **Revisión de Codex antes de cada commit.** Ningún commit sin pasar por `codex review --uncommitted` y resolver sus hallazgos (paso 5).
4. **Orden.** Las tareas de una fase van en orden salvo que su campo *Depende de* permita otra cosa. No se empieza una fase sin cerrar la anterior ([TESTING-ADVERSARIAL §5](../TESTING-ADVERSARIAL.md#5-criterio-de-salida-por-fase)).
5. **Ramas por hito.** Cada hito se trabaja en `fase-N/hito-M` y se fusiona por PR con rebase (ESTANDARES §9).
6. **Push y PR solo con permiso del autor.** Pedir que se ejecute una tarea del plan autoriza su commit local; subirlo o abrir el PR se pide aparte.

## Preparación (una vez, en F0-T01)

- **Codex CLI corre en el equipo del autor** (WSL), no en el contenedor: es una herramienta del autor, no del proyecto, y ahí su sandbox funciona (dentro del contenedor no puede crear namespaces). Su sesión y configuración viven en `~/.codex`, nunca en el repo. Se inicia sesión una vez con `codex login`.
- **Identidad de git en el clon:** el contenedor no ve el `~/.gitconfig` del equipo, así que se copia al repo una vez, desde el equipo: `git config user.name "$(git config --global user.name)"` y lo mismo con `user.email`.
- **Todo lo demás, dentro del contenedor `dev`** ([README](../../README.md#desarrollo-local)): tests, lint, gitleaks y los commits, para que los hooks usen el Bun del contenedor.
- **Hooks:** desde F0-T03, que crea `lefthook.yml`, `bunx lefthook install` (en el contenedor) deja activos los de `pre-commit` y `commit-msg`. El commit de F0-T01 no pasa por hooks.
- **Aviso de privacidad:** `codex review` envía el diff a OpenAI. Nunca debe haber secretos en el árbol de trabajo; gitleaks lo vigila (`repo.no-secrets-in-history`).

## Ciclo de una tarea

Se ejecuta completo para cada tarea. Todos los comandos corren en el contenedor `dev`, desde `/workspace`, salvo la revisión de Codex (paso 5), que corre en el equipo del autor desde la raíz del repo.

1. **Leer.** La tarea en su plan, las secciones del PRD, TRD y FLUJO que cita y los tests que lista.
2. **Rojo.** Escribir primero los tests adversariales de la tarea y los de comportamiento. Ejecutarlos y comprobar que fallan por la razón esperada:
   ```bash
   bun test --timeout 30000 <archivos de la tarea>
   ```
3. **Verde.** Implementar lo mínimo que los hace pasar, respetando ESTANDARES §1.
4. **Comprobaciones.** Todas deben pasar:
   ```bash
   bash scripts/check-secrets.sh && bash scripts/check-secrets.test.sh
   bun fmt --check && bun lint && bun run typecheck && bun run test
   # solo si la tarea toca la web, desde el equipo (fuera de dev):
   docker compose -f compose.dev.yml --profile e2e run --build --rm e2e
   ```
   Las tareas de arranque ejecutan solo lo que ya existe: F0-T01, `scripts/check-dev-container.sh`, `scripts/check-secrets.sh` y `scripts/check-secrets.test.sh`; F0-T02 crea los comandos de Bun y desde ahí se exigen; F0-T03 activa los hooks.
5. **Revisión de Codex.** Solo si `scripts/check-secrets.sh` acaba de pasar en el paso 4: Codex envía el diff a OpenAI y ningún secreto debe salir del equipo.
   ```bash
   # en el equipo del autor, no en el contenedor
   # Sin tubería: así el código de salida es el de Codex, y si falla no se sigue.
   mkdir -p .reviews && codex review --uncommitted > .reviews/<id-de-tarea>.md 2>&1 && tail -n 60 .reviews/<id-de-tarea>.md
   ```
   (`.reviews/` está en `.gitignore`.) Cada hallazgo se clasifica:
   - **Bloqueante:** fallo de seguridad o permisos, pérdida de datos, test que no prueba lo que dice, o una violación de ESTANDARES §1. Se corrige siempre.
   - **A corregir:** un bug, una carrera, un caso límite o un error mal tratado. Se corrige, o se justifica en el cuerpo del commit por qué no aplica.
   - **Opcional:** estilo o preferencia. Se decide en el momento.

   Tras corregir se vuelve al paso 4 y se repite la revisión hasta que no queden bloqueantes ni hallazgos a corregir sin resolver. Si un hallazgo descubre un ataque que el catálogo no tenía, se añade como test (rojo, luego verde) antes de seguir. Si Codex no está disponible, **no se commitea**: la tarea espera.
6. **Marcar.** Cambiar `- [ ]` por `- [x]` en la tarea dentro de su plan.
7. **Commit.** Con el formato de ESTANDARES §9, partiendo del mensaje propuesto en la tarea y ajustando el cuerpo a lo que de verdad se hizo:
   ```bash
   git add -A
   git commit -F .git/COMMIT_EDITMSG_TAREA   # mensaje escrito en ese archivo
   ```
   El hook `commit-msg` valida tipo, ámbito, gitmoji, cuerpo y pies. El pie `Revisión` dice el resultado real, por ejemplo `Codex (sin hallazgos)` o `Codex (3 hallazgos: 2 corregidos, 1 justificado arriba)`.

## Formato de cada tarea en los planes

```markdown
### F1-T06 · Título corto
- [ ] Hecha
- **Hito:** número y nombre.
- **Depende de:** tareas previas, si no es la anterior.
- **Hace:** qué se construye y dónde, con enlaces a la especificación.
- **Tests primero:** ids del catálogo adversarial + tests de comportamiento.
- **Commit:** mensaje propuesto (cabecera, cuerpo y pies).
```

Los mensajes propuestos son el punto de partida: el pie `Revisión` siempre se rellena con el resultado real y el cuerpo se corrige si la implementación cambió algo.

## Cierre de un hito y de una fase

- **Hito:** todas sus tareas marcadas, CI en verde en la rama, PR con el resumen y fusión por rebase. Hasta que F0-T20 crea la CI, la sustituye el paso 4 completo ejecutado en el contenedor sobre la punta de la rama, con su salida pegada en el PR.
- **Fase:** además, los criterios de éxito del PRD que cierra la fase verificados, todos los tests con fase igual o anterior en verde, y una sesión de ataque manual cuyos hallazgos entran al catálogo como tests. La última tarea de cada plan es ese cierre.
