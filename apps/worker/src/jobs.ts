// Los jobs del worker (TRD §7 y §11): `event.process`, uno por evento, y `pomodoro.complete`, que
// cierra una sesión de foco al llegar a cero.
import { completeFocus, type createLogger, type Db, type Jobs, processEvent } from "@foco/core";

export async function handleJobs(
  jobs: Jobs,
  options: { db: Db; log: ReturnType<typeof createLogger> },
): Promise<void> {
  const { db, log } = options;
  // Aún sin efectos (TRD §7, punto 4): relee el evento y termina.
  await jobs.onEventProcess(async ({ eventId }) => {
    if ((await processEvent(db, { eventId })) === "skipped") {
      log.warn({ eventId }, "event.process de un evento que ya no existe o no valida");
    }
  });
  await jobs.onFocusComplete((timer) => completeFocus(db, timer));
}
