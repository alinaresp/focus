import type { UseCaseExample } from "../../../test/events";
import { session } from "../../../test/invitations";
import { startFocus } from "./start";
import type { pauseFocus } from "./pause";

export const example: UseCaseExample<Parameters<typeof pauseFocus>[1]> = {
  input: async (world, db) => {
    const actor = session(world.people.member);
    await startFocus(db, { actor, kind: "focus" });
    return { actor };
  },
  emits: ["pomodoro.paused"],
};
