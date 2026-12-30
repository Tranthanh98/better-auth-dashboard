import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

const FIELD_CLASS =
  "border-input bg-background placeholder:text-muted-foreground w-full rounded-md border px-3 disabled:opacity-50 aria-invalid:border-destructive";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return (
    <input data-slot="input" className={cn(FIELD_CLASS, "h-9", className)} {...props} />
  );
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(FIELD_CLASS, "min-h-20 py-2", className)}
      {...props}
    />
  );
}

/** The browser's own select. Radix's adds inline styles that the policy blocks. */
export function Select({ className, ...props }: ComponentProps<"select">) {
  return (
    <select
      data-slot="select"
      className={cn(FIELD_CLASS, "h-9 px-2", className)}
      {...props}
    />
  );
}
