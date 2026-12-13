"use client";

import { toast } from "sonner";
import { renameHousehold } from "@/app/actions";
import { useSave } from "@/components/attempt";
import { Form } from "@/components/form";
import { PendingButton } from "@/components/pending-button";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { submitKeepingValues } from "@/components/submit-keeping-values";

export function RenameForm({ name }: { name: string }) {
  const [, action, pending] = useSave(renameHousehold, () => toast.success("Namnet är sparat"));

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
