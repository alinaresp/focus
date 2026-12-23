// Lo que se mueve en una página (DESIGN-SYSTEM §8).
import type { Page } from "@playwright/test";

export interface Motion {
  /** Qué se anima, en palabras: el elemento y la transición o los fotogramas. */
  what: string;
  properties: string[];
  duration: number;
}

/** Espera a que acabe lo que se esté animando: a medias, ni las medidas ni el contraste valen. */
export const settled = (page: Page): Promise<void> =>
  page.evaluate(async () => {
    await new Promise(requestAnimationFrame);
    await Promise.allSettled(document.getAnimations().map((animation) => animation.finished));
  });

/** Apunta desde ahora, en cada página, todas las animaciones y transiciones que se vean. */
export async function recordMotion(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const seen = new Set<Animation>();
    const log: unknown[] = [];
    Object.assign(window, { motionLog: log });
    const look = () => {
      for (const animation of document.getAnimations()) {
        if (seen.has(animation) || !(animation.effect instanceof KeyframeEffect)) continue;
        seen.add(animation);
        const { target, pseudoElement } = animation.effect;
        const properties = new Set(animation.effect.getKeyframes().flatMap(Object.keys));
        for (const key of ["offset", "computedOffset", "easing", "composite"]) {
          properties.delete(key);
        }
        const name =
          animation instanceof CSSAnimation ? animation.animationName : animation.constructor.name;
        log.push({
          what: `${target?.tagName.toLowerCase()}${pseudoElement ?? ""} ${name}`,
          properties: [...properties],
          // Una transición que se interrumpe vuelve en menos tiempo: cuenta la que se declara.
          duration:
            animation instanceof CSSTransition && target !== null
              ? Number.parseFloat(getComputedStyle(target, pseudoElement).transitionDuration) * 1000
              : Number(animation.effect.getComputedTiming().duration),
        });
      }
      requestAnimationFrame(look);
    };
    look();
  });
}

export const recorded = (page: Page): Promise<Motion[]> =>
  page.evaluate(() => (window as unknown as { motionLog: Motion[] }).motionLog.splice(0));
