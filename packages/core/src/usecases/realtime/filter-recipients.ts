// A quién de los suscritos a un canal se entrega un evento y en qué forma (TRD §8): se decide con el
// estado de hoy, antes de cada envío, porque el orden de `seq` no es el de confirmación y una
// revocación pudo confirmarse en medio. Las reglas están en `realtime/outcomes.ts`.
import type { StoredEvent } from "../../events/outbox";
import { decideOutcomes, type Outcome } from "../../realtime/outcomes";
import { readUseCase } from "../define";

export const filterRecipients = readUseCase(
  "realtime.filterRecipients",
  async (
    tx,
    input: { event: StoredEvent; channel: string; userIds: readonly string[] },
  ): Promise<Map<string, Outcome>> => {
    const { event, channel, userIds } = input;
    const [outcomes] = await decideOutcomes(tx, { events: [event], channel, userIds });
    return outcomes ?? new Map<string, Outcome>();
  },
);
