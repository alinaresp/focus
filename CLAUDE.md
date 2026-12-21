@AGENTS.md

## Específico de Claude Code

- **Commits:** solo cuando el autor lo pide. Pedir que ejecutes una tarea de [docs/plan/](docs/plan/README.md) incluye su commit, hecho tras la revisión de Codex y con el formato de [ESTANDARES §9](docs/ESTANDARES.md#9-commits-ramas-y-pull-requests). **Push y PR, nunca** sin que el autor lo pida en ese momento.
- **Ramas:** cerrar un hito incluye fusionar en local su rama a `develop` por avance rápido y borrarla; cerrar una fase, fusionar `develop` a `main` ([ESTANDARES §9](docs/ESTANDARES.md#ramas-y-pull-requests)).
- **Codex** corre en WSL, fuera del contenedor (`codex review --uncommitted` desde la raíz del repo); es la única herramienta que no va en Docker. Si no está disponible o no tiene sesión, detente y avisa; no se commitea sin su revisión.
- **Modo plan** antes de empezar una fase, de cambiar una decisión del TRD o de tocar `can()`, el outbox o la autenticación.
- **Todo comando en el contenedor `dev`** ([README](README.md#desarrollo-local)). Si algo pide instalarse en el anfitrión, detente y pregunta.
- **Documentación de librerías**: consulta Context7 antes de usar la API de cualquier librería del TRD; las versiones del proyecto son de diciembre de 2026 y pueden ser más nuevas que tu entrenamiento.
- **Interfaz**: antes de construir o cambiar una pantalla, contrasta con [FLUJO](docs/FLUJO.md) y [DESIGN-SYSTEM](docs/DESIGN-SYSTEM.md); para comprobarla en un navegador real usa Playwright dentro del contenedor.
- **Idioma**: responde y documenta en español; identificadores de código en inglés ([ESTANDARES §3](docs/ESTANDARES.md#3-nombres-e-idioma)).
- **Dudas de producto** (qué debe hacer algo, para quién): pregunta al autor en vez de suponer. Dudas técnicas con una respuesta razonable: decide, dilo y anótalo en el TRD si es una decisión.
