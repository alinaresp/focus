import type { UseCaseExample } from "../../../test/events";
import { session } from "../../../test/invitations";
import { startFocus } from "./start";
import type { stopFocus } from "./stop";

export const example: UseCaseExample<Parameters<typeof stopFocus>[1]> = {
  input: async (world, db) => {
    const actor = session(world.people.member);
    await startFocus(db, { actor, kind: "focus" });
    return { actor };
  },
  emits: ["pomodoro.completed"],
};
