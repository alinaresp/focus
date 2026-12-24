# Lecciones

> El cerebro de los agentes: tropiezos que ya costaron una ronda y no se deducen del código ni de la especificación. `Explore` lo lee al preparar cada tarea y pasa solo lo que le aplica. Una regla va en ESTANDARES, una decisión en el TRD y un pendiente en el §4 de su plan: aquí se enlaza, no se copia. Como mucho 40 lecciones de 300 caracteres (`scripts/task.sh commit` lo comprueba); al añadir una, borra la que ya no sirva.

- **Docker:** cortar `docker compose exec` no para lo que corre dentro de `dev`. Se para con `scripts/task.sh stop`.
- **Bash:** `set -e` no actúa dentro de `( … ) || x` ni de un `if`: un paso fallido sigue adelante. En un script que sube o borra, `|| die` en cada paso.
- **Bash:** con `pipefail`, `algo | grep -q x` puede fallar aunque haya acierto: `grep -q` corta la tubería. Usa `grep x > /dev/null`.
- **Tests en `dev`:** nadie recoge los procesos difuntos (PID 1 es `sleep`); al comprobar que algo murió, no cuentes los de estado `Z`.
- **Codex:** no puede ejecutar los tests (no ve Docker): su «no se pudieron ejecutar» no es un hallazgo. Escribe su respuesta dos veces.
- **Codex:** `osascript -e` pasa los argumentos a `on run argv` sin necesidad de `-`; el hallazgo que pide añadirlo es falso.
- **CLI:** una lectura de estado que ya viajaba puede llegar después de un cambio local; ordena por lo que se pidió, no solo por `serverNow` (F2-T12).
- **Commits:** `commit-msg` rechaza el pie `Co-Authored-By` y las líneas del cuerpo de más de 100 caracteres; no los pongas en `.git/<tarea>.msg` (F2-T12b, F2-T13).
- **Tests en vivo:** antes de cortar una conexión, espera al último evento y a que acabe la lectura que provoca; y deshaz el corte en `finally`, o un fallo arrastra a los tests siguientes (F2-T13).
- **CI en GitHub:** los scripts que corren en el equipo (`scripts/ci.sh`, `check-images.sh`) usan allí las herramientas de GNU, y un PR se prueba sobre una fusión que crea GitHub, no sobre la rama (F2-T14b).
