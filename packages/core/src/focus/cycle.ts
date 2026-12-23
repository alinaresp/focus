// Ciclo de foco (CONTEXT, «Ciclo de foco»): qué foco toca y si el descanso es corto o largo. Cuenta
// los focos completados; los descartados no. Un ciclo se queda atrás tras el descanso largo o si
// pasan más de dos horas desde la última sesión (TRD D72).
import type { FocusSettings } from "./settings";
import type { SessionKind } from "./values";

export const CYCLE_GAP_HOURS = 2;

export interface CycleMark {
  kind: SessionKind;
  /** Qué foco del ciclo es; un descanso lleva el del foco al que sigue (0 si no sigue a ninguno). */
  cycleIndex: number;
}

export interface CycleStep extends CycleMark {
  minutes: number;
  longBreak: boolean;
}

/** La sesión de ese tipo que sigue a `last`, con sus minutos según los ajustes. */
export function stepAfter(
  last: CycleMark | null,
  kind: SessionKind,
  settings: FocusSettings,
): CycleStep {
  const every = settings.longBreakEvery;
  if (kind === "focus") {
    const cycleIndex = last === null || last.cycleIndex >= every ? 1 : last.cycleIndex + 1;
    return { kind, cycleIndex, minutes: settings.focusMinutes, longBreak: false };
  }
  const cycleIndex = last?.cycleIndex ?? 0;
  const longBreak = last?.kind === "focus" && cycleIndex >= every;
  const minutes = longBreak ? settings.longBreakMinutes : settings.shortBreakMinutes;
  return { kind, cycleIndex, minutes, longBreak };
}

/** Por dónde iba el ciclo antes de una sesión descartada: lo que toca sigue siendo lo mismo. */
export function before(discarded: CycleMark): CycleMark | null {
  const { kind, cycleIndex } = discarded;
  if (kind === "break") return cycleIndex === 0 ? null : { kind: "focus", cycleIndex };
  return cycleIndex === 1 ? null : { kind: "break", cycleIndex: cycleIndex - 1 };
}

/** Lo que toca después de `last`: tras un foco, un descanso; si no, un foco. */
export const nextStep = (last: CycleMark | null, settings: FocusSettings): CycleStep =>
  stepAfter(last, last?.kind === "focus" ? "break" : "focus", settings);
