// Las tools con el scope `pomodoro`: la sesión de foco de la cuenta, la misma que ven la web y la
// terminal (PRD §10).
import {
  type FocusSettingsChange,
  MAX_LONG_BREAK_EVERY,
  MAX_SESSION_MINUTES,
} from "@foco/core/focus-forms";
import { z } from "zod";
import { CliError, EXIT, fromReason } from "../errors";
import { focusStats, focusStatus, startFocus, stopFocus } from "../focus-operations";
import { ref } from "./inputs";
import type { AddTool } from "./server";

const minutes = (what: string) =>
  z.number().int().min(1).max(MAX_SESSION_MINUTES).optional().describe(what);
const date = (what: string) => z.string().max(20).optional().describe(what);

export function focusTools(add: AddTool): void {
  add({
    name: "pomodoro_start",
    effect: "change",
    description: "Inicia un foco, con o sin tarea, o un descanso. Solo hay una sesión a la vez.",
    input: {
      kind: z.enum(["focus", "break"]).default("focus").describe("Foco o descanso."),
      task: ref("Clave o id de la tarea a la que se dedica el foco.").optional(),
      minutes: minutes("Cuánto dura. Sin decirlo, lo de los ajustes."),
    },
    run: async (session, args) => {
      if (args.kind === "break" && args.task !== undefined) {
        throw new CliError(EXIT.usage, "Un descanso no se dedica a una tarea.", "usage");
      }
      return startFocus(session, args);
    },
  });
  add({
    name: "pomodoro_pause",
    effect: "change",
    description: "Pausa la sesión en marcha.",
    input: {},
    run: (session) => session.focus((api) => api.focus.pause.mutate({})),
  });
  add({
    name: "pomodoro_resume",
    effect: "change",
    description: "Reanuda la sesión en pausa.",
    input: {},
    run: (session) => session.focus((api) => api.focus.resume.mutate({})),
  });
  add({
    name: "pomodoro_stop",
    // Con `discard`, el tiempo que llevaba se pierde.
    effect: "delete",
    description: "Termina la sesión y cuenta sus minutos reales.",
    input: {
      discard: z.boolean().default(false).describe("La anula: no cuenta nada."),
    },
    run: async (session, args) => (await stopFocus(session, args.discard)).result,
  });
  add({
    name: "pomodoro_status",
    effect: "read",
    description: "La sesión en marcha, con lo que lleva, o lo que toca si no hay ninguna.",
    input: {},
    run: (session) => focusStatus(session),
  });
  add({
    name: "pomodoro_stats",
    effect: "read",
    description: "Tu tiempo de foco por día y por tarea. Sin fechas, los últimos siete días.",
    input: {
      days: z
        .literal([1, 7])
        .optional()
        .describe("Hoy (1) o los últimos siete días (7). No se combina con las fechas."),
      from: date("Desde este día: 2027-01-31."),
      to: date("Hasta este día, incluido."),
      workspace: z
        .string()
        .max(20)
        .optional()
        .describe("Solo tareas de este workspace, por su clave."),
      task: ref("Solo esta tarea, por su clave o su id.").optional(),
    },
    run: async (session, args) => {
      if (args.days !== undefined && (args.from ?? args.to) !== undefined) {
        throw new CliError(EXIT.usage, "`days` no se combina con `from` ni `to`.", "usage");
      }
      return focusStats(session, args);
    },
  });
  add({
    name: "pomodoro_settings_get",
    effect: "read",
    description: "Tus ajustes de foco.",
    input: {},
    run: (session) => session.focus((api) => api.focus.settings.query()),
  });
  add({
    name: "pomodoro_settings_update",
    effect: "change",
    description: "Cambia tus ajustes de foco. Los que no se dicen no se tocan.",
    input: {
      focus_minutes: minutes("Minutos de un foco."),
      short_break_minutes: minutes("Minutos de un descanso corto."),
      long_break_minutes: minutes("Minutos de un descanso largo."),
      long_break_every: z
        .number()
        .int()
        .min(1)
        .max(MAX_LONG_BREAK_EVERY)
        .optional()
        .describe("Focos entre descansos largos."),
      auto_start_break: z.boolean().optional().describe("El descanso empieza solo."),
      auto_start_focus: z.boolean().optional().describe("El foco siguiente empieza solo."),
      sound: z.boolean().optional().describe("Suena al terminar."),
    },
    run: async (session, args) => {
      const said = {
        focusMinutes: args.focus_minutes,
        shortBreakMinutes: args.short_break_minutes,
        longBreakMinutes: args.long_break_minutes,
        longBreakEvery: args.long_break_every,
        autoStartBreak: args.auto_start_break,
        autoStartFocus: args.auto_start_focus,
        sound: args.sound,
      };
      const changes = Object.fromEntries(
        Object.entries(said).filter(([, value]) => value !== undefined),
      ) as FocusSettingsChange;
      if (Object.keys(changes).length === 0) throw fromReason("no_changes");
      return session.focus((api) => api.focus.updateSettings.mutate(changes));
    },
  });
}
