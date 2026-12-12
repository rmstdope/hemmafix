import { startTransition } from "react";

/**
 * Closes a form after its save, in the same commit that puts the saved values on the page.
 *
 * The values come back in the server action's own answer, as a transition React holds until the
 * save has finished. A state update made after an `await` is urgent instead and commits first, so
 * a form closed that way could be reopened on the values from before the save.
 */
export function closeWithSaved(close: () => void) {
  startTransition(close);
}
