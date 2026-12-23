import type { UseCaseExample } from "../../../test/events";
import { passMinutes } from "../../../test/focus";
import { session } from "../../../test/invitations";
import type { completeFocus } from "./complete";
import { startFocus } from "./start";

export const example: UseCaseExample<Parameters<typeof completeFocus>[1]> = {
  input: async (world, db) => {
    const userId = world.people.member;
    const state = await startFocus(db, { actor: session(userId), kind: "focus" });
    await passMinutes(db, userId, 25);
    return { sessionId: state.session!.id, generation: 0 };
  },
  emits: ["pomodoro.completed"],
};
