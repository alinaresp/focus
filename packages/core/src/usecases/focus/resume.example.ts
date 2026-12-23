import type { UseCaseExample } from "../../../test/events";
import { session } from "../../../test/invitations";
import { pauseFocus } from "./pause";
import { startFocus } from "./start";
import type { resumeFocus } from "./resume";

export const example: UseCaseExample<Parameters<typeof resumeFocus>[1]> = {
  input: async (world, db) => {
    const actor = session(world.people.member);
    await startFocus(db, { actor, kind: "focus" });
    await pauseFocus(db, { actor });
    return { actor };
  },
  emits: ["pomodoro.resumed"],
};
