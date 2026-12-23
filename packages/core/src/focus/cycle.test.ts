import { describe, expect, test } from "bun:test";
import { before, type CycleMark, nextStep, stepAfter } from "./cycle";
import { FOCUS_DEFAULTS } from "./values";

const settings = { ...FOCUS_DEFAULTS, longBreakEvery: 3 };

describe("ciclo de foco", () => {
  test("focos y descansos se alternan, y el largo llega tras el último foco del ciclo", () => {
    const seen: string[] = [];
    let last: CycleMark | null = null;
    for (let i = 0; i < 8; i++) {
      const step = nextStep(last, settings);
      seen.push(`${step.kind} ${step.cycleIndex} ${step.minutes}${step.longBreak ? " largo" : ""}`);
      last = step;
    }
    expect(seen).toEqual([
      "focus 1 25",
      "break 1 5",
      "focus 2 25",
      "break 2 5",
      "focus 3 25",
      "break 3 15 largo",
      "focus 1 25",
      "break 1 5",
    ]);
  });

  test("saltarse el descanso sigue el ciclo, también el largo", () => {
    expect(stepAfter({ kind: "focus", cycleIndex: 1 }, "focus", settings).cycleIndex).toBe(2);
    expect(stepAfter({ kind: "focus", cycleIndex: 3 }, "focus", settings).cycleIndex).toBe(1);
  });

  test("un descanso sin foco antes es corto y no gasta un foco del ciclo", () => {
    const rest = stepAfter(null, "break", settings);
    expect(rest).toEqual({ kind: "break", cycleIndex: 0, minutes: 5, longBreak: false });
    expect(nextStep(rest, settings).cycleIndex).toBe(1);
  });

  test("descartar deja lo que tocaba, sea foco o descanso", () => {
    let last: CycleMark | null = null;
    for (let i = 0; i < 8; i++) {
      const step = nextStep(last, settings);
      // Tras el descanso largo, el primer foco descartado se repite igual.
      expect(nextStep(before(step), settings)).toEqual(step);
      last = step;
    }
    expect(before({ kind: "break", cycleIndex: 0 })).toBeNull();
  });

  test("dos descansos seguidos: el segundo ya no es largo", () => {
    const long = stepAfter({ kind: "focus", cycleIndex: 3 }, "break", settings);
    expect(long.longBreak).toBe(true);
    expect(stepAfter(long, "break", settings).longBreak).toBe(false);
  });

  test("bajar «cada cuántos focos» a medio ciclo adelanta el descanso largo", () => {
    const step = nextStep({ kind: "focus", cycleIndex: 3 }, { ...settings, longBreakEvery: 2 });
    expect(step.longBreak).toBe(true);
  });
});
