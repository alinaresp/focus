---
name: orquestar
description: Decide quién hace un trabajo en Foco (tú, Explore, coder o /foco-hito) gastando los menos tokens posibles sin perder calidad, y diagnostica una orquestación detenida. Úsalo antes de delegar trabajo o cuando /foco-hito se pare.
argument-hint: "[qué hay que hacer, o vacío para diagnosticar]"
---

# Orquestar

Encargo: $ARGUMENTS

## Quién lo hace

Elige la primera fila que encaje. Cada agente nuevo vuelve a cargar instrucciones y contexto: menos agentes suele ser más barato y más fiable.

| Trabajo | Quién |
|---|---|
| Pocas líneas, o un archivo que ya conoces | Tú, sin agentes |
| Encontrar o entender algo repartido por muchos archivos | Un `Explore` (Haiku), con una pregunta concreta |
| Un cambio acotado fuera del plan | Un `coder` (Sonnet), con rutas, regla y cómo comprobarlo |
| Una tarea de `docs/plan/` | `/foco-hito`, solo si el autor lo pide |
| Decisión de producto | El autor. No delegues la duda |

- En paralelo, solo trabajos que no toquen los mismos archivos. Las tareas del plan van en serie.
- El encargo lleva lo que ya sabes (rutas, citas, lo descartado) y qué debe devolver. No pidas que te copien archivos.
- Para seguir con algo, `SendMessage` al mismo agente en vez de crear otro.
- No repitas tú lo que has delegado: comprueba el resultado con `scripts/task.sh` o con el diff.
- Permisos (`can()`), outbox y autenticación: revisa tú el diff aunque Codex no encuentre nada.

## Las piezas

- **Cerebro**, `docs/plan/lecciones.md`: tropiezos ya pagados. Míralo antes de investigar un fallo raro; añade uno solo si costó una ronda y no se deduce del repo.
- **Vigilador**, `scripts/agent-guard.sh`: hook que bloquea atajos de `Explore` y `coder` sin gastar tokens.
- **Puerta**, `scripts/task.sh`: decide si se commitea o se sube.
- **Uso y paradas del workflow**: [README del plan](../../../docs/plan/README.md#con-el-workflow).

## Si `/foco-hito` se detiene

1. Lee `why` y `detail` de su resultado: casi siempre basta.
2. `scripts/task.sh status` dice qué queda. Si algo sigue corriendo, `scripts/task.sh stop`.
3. Según el motivo:
   - **Duda de producto o necesita al autor:** pregúntale con la cita. No decidas por él.
   - **Codex no disponible:** la tarea espera; avisa.
   - **P0 o P1 repetidos, tests debilitados o comprobaciones en rojo:** mira tú el diff y el hallazgo antes de gastar otra ronda.
   - **El agente no terminó:** reanuda la misma ejecución con `resumeFromRunId`; lo ya hecho sale de caché.
4. El árbol queda con cambios a medias. No los descartes: son trabajo del autor.

El PR necesita el permiso del autor, que lo da en su terminal con `scripts/task.sh allow-pr <rama>`. Pídeselo; no lo ejecutes tú.

## Al terminar

Di qué quedó hecho y comprobado, qué no, y los tokens de salida por tarea (`outputTokens`). Si una tarea gastó mucho más que las demás, di en qué paso.
