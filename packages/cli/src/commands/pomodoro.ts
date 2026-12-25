// `foco pomodoro`: la misma sesión de foco que ven la web y los demás clientes de la cuenta (PRD §10).
import {
  type FocusSettingsChange,
  MAX_LONG_BREAK_EVERY,
  MAX_SESSION_MINUTES,
} from "@foco/core/focus-forms";
import { type Command, Option } from "commander";
import { clockText, durationText, type FocusSession, type FocusState } from "../clock";
import { kindName, sessionTitle, watch } from "../countdown";
import { CliError, EXIT } from "../errors";
import type { Io } from "../io";
import { json, plain, table } from "../output";
import { workspaceIdOf } from "../refs";
import { openSession, type Outputs, parseKey, type Session } from "../session";
import { noTask } from "../task-ref";

/** Un número entero entre límites, como opción. */
const integer =
  (name: string, max: number) =>
  (typed: string): number => {
    const value = Number(typed);
    if (/^\d{1,4}$/.test(typed.trim()) && value >= 1 && value <= max) return value;
    throw new CliError(EXIT.usage, `${name} es un número de 1 a ${max}.`, "number_invalid");
  };
const minutes = (name: string) => integer(name, MAX_SESSION_MINUTES);
const onOff = (flags: string, description: string) =>
  new Option(flags, description).choices(["on", "off"]);

const noSession = () =>
  new CliError(EXIT.notFound, "No hay ninguna sesión en marcha.", "no_focus_session");

function described(state: FocusState): string {
  const { session, next } = state;
  if (session === null) {
    return `No hay ninguna sesión en marcha. Toca ${stepText(next)}.\n`;
  }
  const planned = session.plannedMinutes * 60_000;
  const left = clockText(Math.max(0, planned - session.elapsedMs));
  const paused = session.status === "paused" ? " · en pausa" : "";
  return `● ${sessionTitle(session)}\n  Quedan ${left} de ${clockText(planned)}${paused}\n`;
}
const stepText = ({ kind, minutes: length }: FocusState["next"]) =>
  `${kind === "focus" ? "un foco" : "un descanso"} de ${length} min`;

/** Una sesión que acabó, con los minutos y la tarea que dice el servidor: el acceso a ella pudo
 * perderse mientras tanto. */
function closed({ id, kind, plannedMinutes }: FocusSession, { ended }: FocusState) {
  const known = ended?.id === id ? ended : null;
  return { id, kind, plannedMinutes, elapsedMs: known?.ms ?? null, task: known?.task ?? null };
}

export function pomodoroCommands(program: Command, io: Io, asJson: () => boolean): void {
  const print = (value: unknown, text: () => string) => io.out(asJson() ? json(value) : text());
  const pomodoro = program.command("pomodoro").description("Tu sesión de foco y tus descansos");
  const status = (session: Session) => session.focus((api) => api.focus.status.query());

  /** Espera a que termine y avisa. Tras un foco sigue con su descanso, si empieza solo o se quiere. */
  async function waitFor(session: Session, first: FocusState): Promise<void> {
    /** En JSON, un solo resultado al final: el foco y, si lo hubo, su descanso. */
    const seen: unknown[] = [];
    const say = (text: string) => {
      if (!asJson()) io.out(text);
    };
    const finish = (now: FocusState) => {
      if (asJson()) io.out(json({ sessions: seen, now }));
    };
    let state = first;
    for (;;) {
      const watched = state.session;
      if (watched === null) return;
      const screen = { ...io, outTty: io.outTty && !asJson() };
      const { how, state: after } = await watch(screen, session, state);
      const name = kindName(watched.kind);
      if (how === "left") {
        throw new CliError(
          EXIT.unexpected,
          "La sesión sigue en marcha. Vuelve a verla con «foco pomodoro status --watch».",
          "left",
        );
      }
      const finished = how === "finished";
      // De la tarea y de los minutos, lo que dice el servidor al acabar: el acceso pudo perderse
      // mientras contaba, y sin conexión no se sabe cuándo se detuvo.
      const ended = after.ended?.id === watched.id ? after.ended : null;
      seen.push({ finished: ended === null ? null : finished, ...closed(watched, after) });
      if (finished) {
        if (after.sound) io.bell();
        const task = ended?.task;
        await io.notify({
          title: `${name} completado`,
          body:
            task?.visible === true
              ? `${task.key} ${plain(task.title)}`
              : `${watched.plannedMinutes} min`,
          ...(after.sound ? {} : { silent: true as const }),
        });
      }
      const next = after.session;
      say(
        finished
          ? `✔ ${name} completado (${watched.plannedMinutes} min).\n`
          : ended === null
            ? `✔ ${name} terminado.\n`
            : `✔ ${name} terminado antes de tiempo (${durationText(ended.ms)}).\n`,
      );
      if (next !== null) say(`● Ya ha empezado: ${sessionTitle(next)}\n`);
      if (next !== null) {
        // Solo el descanso que continúa al foco mirado: nada se ha cerrado después de él (D81).
        if (watched.kind !== "focus" || next.kind !== "break" || ended === null) {
          return finish(after);
        }
        state = after;
        continue;
      }
      if (!finished || after.next.kind !== "break" || !io.interactive || asJson()) {
        return finish(after);
      }
      if (!(await io.confirm(`¿${stepText(after.next).replace(/^un d/, "D")}?`))) return;
      state = await session.focus((api) => api.focus.start.mutate({ kind: "break" }));
    }
  }

  pomodoro
    .command("start")
    .description("Inicia un foco, con o sin tarea, o un descanso")
    .addOption(new Option("--task <tarea>", "tarea a la que se dedica: clave o id"))
    .option("--minutes <n>", "minutos, si no son los de tus ajustes", minutes("--minutes"))
    .addOption(new Option("--break", "un descanso en vez de un foco").conflicts("task"))
    .option("--wait", "espera a que termine y avisa con campana y notificación")
    .action(async (options: { task?: string; minutes?: number; break?: true; wait?: true }) => {
      const session = await openSession(io);
      const { task, minutes: length } = options;
      const state = await session.focus(
        (api) =>
          api.focus.start.mutate({
            kind: options.break === true ? "break" : "focus",
            ...(task === undefined ? {} : { taskId: task }),
            ...(length === undefined ? {} : { minutes: length }),
          }),
        task === undefined ? {} : { missing: noTask(task), alsoRead: true },
      );
      if (options.wait === true) await waitFor(session, state);
      else print(state, () => described(state));
    });

  pomodoro
    .command("pause")
    .description("Pausa la sesión")
    .action(async () => {
      const state = await (await openSession(io)).focus((api) => api.focus.pause.mutate({}));
      print(state, () => described(state));
    });
  pomodoro
    .command("resume")
    .description("Reanuda la sesión")
    .action(async () => {
      const state = await (await openSession(io)).focus((api) => api.focus.resume.mutate({}));
      print(state, () => described(state));
    });
  pomodoro
    .command("stop")
    .description("Termina la sesión y cuenta sus minutos reales")
    .option("--discard", "la anula: no cuenta nada")
    .action(async (options: { discard?: true }) => {
      const session = await openSession(io);
      // Se detiene la que se ha visto: si entre medias empieza otra, esa no se toca.
      const { session: active } = await status(session);
      if (active === null) throw noSession();
      const target = { sessionId: active.id };
      const discard = options.discard === true;
      const state = await session.focus((api) =>
        discard ? api.focus.discard.mutate(target) : api.focus.stop.mutate(target),
      );
      const name = kindName(active.kind);
      const ended = closed(active, state);
      print({ discarded: discard, session: ended, now: state }, () =>
        [
          discard
            ? `✔ ${name} descartado: no cuenta.\n`
            : `✔ ${name} terminado: ${durationText(ended.elapsedMs ?? active.elapsedMs)}.\n`,
          state.session === null ? "" : `● Ya ha empezado: ${sessionTitle(state.session)}\n`,
        ].join(""),
      );
    });
  pomodoro
    .command("status")
    .description("La sesión en marcha o lo que toca")
    .option("--watch", "la sigue hasta que termina")
    .action(async (options: { watch?: true }) => {
      const session = await openSession(io);
      const state = await status(session);
      if (options.watch === true && state.session !== null) await waitFor(session, state);
      else print(state, () => described(state));
    });

  pomodoro
    .command("stats")
    .description("Tu tiempo de foco; sin fechas, los últimos siete días")
    .addOption(new Option("--day", "solo hoy").conflicts(["week", "from", "to"]))
    .addOption(new Option("--week", "los últimos siete días").conflicts(["from", "to"]))
    .option("--from <fecha>", "desde este día (2027-01-31)")
    .option("--to <fecha>", "hasta este día, incluido")
    .option("--workspace <clave>", "solo tareas de un workspace")
    .option("--task <tarea>", "solo una tarea")
    .option("--csv", "las sesiones, una por línea, en CSV")
    .action(
      async (options: {
        day?: true;
        week?: true;
        from?: string;
        to?: string;
        workspace?: string;
        task?: string;
        csv?: true;
      }) => {
        const opened = await openSession(io);
        const { from, to, task } = options;
        const session =
          options.workspace === undefined ? opened : opened.within(parseKey(options.workspace));
        const workspaceId = options.workspace === undefined ? null : await workspaceIdOf(session);
        const range = {
          ...(options.day === true ? { days: 1 } : options.week === true ? { days: 7 } : {}),
          ...(from === undefined ? {} : { from }),
          ...(to === undefined ? {} : { to }),
          ...(workspaceId === null ? {} : { workspaceId }),
          ...(task === undefined ? {} : { taskId: task }),
        };
        const context =
          task === undefined ? {} : { missing: noTask(task), alsoRead: true as const };
        if (options.csv === true) {
          const { csv } = await session.focus((api) => api.focus.export.query(range), context);
          io.out(csv);
          return;
        }
        const stats = await session.focus((api) => api.focus.stats.query(range), context);
        print(stats, () => statsText(stats));
      },
    );

  pomodoro
    .command("settings")
    .description("Muestra tus ajustes de foco o los cambia")
    .option("--focus <n>", "minutos de un foco", minutes("--focus"))
    .option("--short <n>", "minutos de un descanso corto", minutes("--short"))
    .option("--long <n>", "minutos de un descanso largo", minutes("--long"))
    .option("--every <n>", "focos entre descansos largos", integer("--every", MAX_LONG_BREAK_EVERY))
    .addOption(onOff("--auto-break <on|off>", "el descanso empieza solo"))
    .addOption(onOff("--auto-focus <on|off>", "el foco siguiente empieza solo"))
    .addOption(onOff("--sound <on|off>", "suena al terminar"))
    .action(
      async (options: {
        focus?: number;
        short?: number;
        long?: number;
        every?: number;
        autoBreak?: "on" | "off";
        autoFocus?: "on" | "off";
        sound?: "on" | "off";
      }) => {
        const changes: FocusSettingsChange = {
          ...(options.focus === undefined ? {} : { focusMinutes: options.focus }),
          ...(options.short === undefined ? {} : { shortBreakMinutes: options.short }),
          ...(options.long === undefined ? {} : { longBreakMinutes: options.long }),
          ...(options.every === undefined ? {} : { longBreakEvery: options.every }),
          ...(options.autoBreak === undefined
            ? {}
            : { autoStartBreak: options.autoBreak === "on" }),
          ...(options.autoFocus === undefined
            ? {}
            : { autoStartFocus: options.autoFocus === "on" }),
          ...(options.sound === undefined ? {} : { sound: options.sound === "on" }),
        };
        const session = await openSession(io);
        const settings = await session.focus((api) =>
          Object.keys(changes).length === 0
            ? api.focus.settings.query()
            : api.focus.updateSettings.mutate(changes),
        );
        const yes = (value: boolean) => (value ? "sí" : "no");
        print(settings, () =>
          table(null, [
            ["Foco", `${settings.focusMinutes} min`],
            ["Descanso corto", `${settings.shortBreakMinutes} min`],
            [
              "Descanso largo",
              `${settings.longBreakMinutes} min, cada ${settings.longBreakEvery} focos`,
            ],
            ["El descanso empieza solo", yes(settings.autoStartBreak)],
            ["El foco siguiente empieza solo", yes(settings.autoStartFocus)],
            ["Suena al terminar", yes(settings.sound)],
          ]),
        );
      },
    );
}

const focuses = (count: number) => (count === 1 ? "1 foco" : `${count} focos`);

function statsText(stats: Outputs["focus"]["stats"]): string {
  const range = stats.from === stats.to ? `El ${stats.from}` : `Del ${stats.from} al ${stats.to}`;
  const head = `${range}: ${durationText(stats.ms)} en ${focuses(stats.sessions)}\n`;
  if (stats.sessions === 0) return head;
  // Un año entero no se lee día a día: los que no tienen nada no salen.
  const days = stats.days.filter(({ sessions }) => sessions > 0);
  return [
    head,
    "\n",
    table(
      ["DÍA", "TIEMPO", "FOCOS"],
      days.map(({ date, ms, sessions }) => [date, durationText(ms), String(sessions)]),
    ),
    "\n",
    table(
      ["TAREA", "TÍTULO", "TIEMPO", "FOCOS"],
      stats.tasks.map(({ task, ms, sessions }) => [
        task?.visible === true ? task.key : "",
        task === null ? "Sin tarea" : task.visible ? task.title : "Tareas no disponibles",
        durationText(ms),
        String(sessions),
      ]),
    ),
  ].join("");
}
