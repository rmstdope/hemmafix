import { startTransition, type FormEvent } from "react";
import { toast } from "sonner";

/**
 * An `onSubmit` that runs a `useActionState` action without React's form reset. A form submitted
 * through `action` is reset once the action settles, errors included, so its fields would drop what
 * was typed and chosen behind the error notice. A form that should clear on success resets itself.
 * A half-typed date is refused here: its value is empty, which the server would take for no date.
 */
export function submitKeepingValues(action: (formData: FormData) => void) {
  return (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const dates = e.currentTarget.querySelectorAll<HTMLInputElement>('input[type="date"]');
    if ([...dates].some((date) => date.validity.badInput)) {
      toast.error("Ogiltigt datum");
      return;
    }
    const formData = new FormData(e.currentTarget);
    startTransition(() => action(formData));
  };
}
