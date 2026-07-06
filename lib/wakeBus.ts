// ponytail: 6-line wake-event bus between the root wake-word hook and
// whichever scene hosts the agent. Zustand would be ceremony for one callback.
let handler: (() => void) | null = null;
export const wakeBus = {
  fire: () => handler?.(),
  onWake: (cb: (() => void) | null) => { handler = cb; },
};
