import type { UseCaseExample } from "../../../test/events";
import { session } from "../../../test/invitations";
import { startFocus } from "./start";
import type { discardFocus } from "./discard";

export const example: UseCaseExample<Parameters<typeof discardFocus>[1]> = {
  input: async (world, db) => {
    const actor = session(world.people.member);
    await startFocus(db, { actor, kind: "focus" });
    return { actor };
  },
  emits: ["pomodoro.abandoned"],
};
