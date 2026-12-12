"use client";

import { useActionState, useEffect } from "react";
import { toast } from "sonner";
import { renameHousehold, type ActionState } from "@/app/actions";
import { Form } from "@/components/form";
import { PendingButton } from "@/components/pending-button";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { submitKeepingValues } from "@/components/submit-keeping-values";
import { SAVE_FAILED } from "@/lib/routine-texts";

export function RenameForm({ name }: { name: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(
    // A request that never gets an answer (no connection) is a failed save, not a page error.
    (prev, formData) => renameHousehold(prev, formData).catch(() => ({ ok: false, error: SAVE_FAILED })),
    { ok: false },
  );

  useEffect(() => {
    if (state.ok) toast.success("Namnet är sparat");
    else if (state.error) toast.error(state.error);
  }, [state]);

  return (
    <Form onSubmit={submitKeepingValues(action)} className="flex gap-2">
      <Input
        name="name"
        defaultValue={name}
        aria-label="Hemmets namn"
        autoComplete="off"
        maxLength={60}
        className="sky-box h-11 text-base md:text-sm"
      />
      <PendingButton pending={pending} type="submit" className={buttonVariants({ className: "h-11 shrink-0" })}>
        Spara
      </PendingButton>
    </Form>
  );
}
