// The one guard around a server action called from a component: a request that gets no answer (a
// dropped connection, a broken server) is a failed save, never the error page.
import { useActionState } from "react";
import { toast } from "sonner";
import type { ActionState } from "@/app/actions";
import { SAVE_FAILED } from "@/lib/routine-texts";

/** The answer of `run`, or `fallback` when the request throws. */
export async function answerOr<T>(run: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await run();
  } catch {
    return fallback;
  }
}

/**
 * `answerOr` for an action. `unanswered` says the home never answered: a caller must then not
 * refresh the page, which without a connection reloads it and loses what was typed.
 */
export function answered<S extends { ok: boolean; error?: string }>(run: () => Promise<S>) {
  return answerOr<(S | ActionState) & { unanswered?: true }>(run, { ok: false, error: SAVE_FAILED, unanswered: true });
}

/** Runs an action; a failure (also a thrown one) is a notice, and the caller learns whether it worked. */
export async function attempt(run: () => Promise<ActionState>): Promise<boolean> {
  const result = await answered(run);
  if (!result.ok) toast.error(result.error ?? SAVE_FAILED);
  return result.ok;
}

/**
 * `useActionState` behind the guard, for a form sent with `submitKeepingValues`: a failure is a
 * notice and the form stays as it was.
 */
export function useSave(
  run: (prev: ActionState, formData: FormData) => Promise<ActionState>,
  onSaved: (result: ActionState, formData: FormData) => void,
) {
  return useActionState<ActionState, FormData>(
    async (prev, formData) => {
      const result = await answered(() => run(prev, formData));
      if (result.ok) onSaved(result, formData);
      else toast.error(result.error ?? SAVE_FAILED);
      return result;
    },
    { ok: false },
  );
}
