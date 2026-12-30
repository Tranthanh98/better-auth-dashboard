import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Command as CommandPrimitive } from "cmdk";
import { Search } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

/** A search box with results, in a dialog. The caller filters the results. */
export function CommandDialog({
  label,
  onClose,
  children,
}: {
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <DialogPrimitive.Root open onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        <div aria-hidden className="fixed inset-0 z-50 bg-black/50" />
        <DialogPrimitive.Content
          data-slot="dialog-content"
          aria-describedby={undefined}
          className="bg-popover text-popover-foreground fixed top-[12vh] left-1/2 z-50 w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-lg border outline-none"
        >
          <DialogPrimitive.Title className="sr-only">{label}</DialogPrimitive.Title>
          <CommandPrimitive shouldFilter={false} label={label} loop>
            {children}
          </CommandPrimitive>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export function CommandInput(
  props: ComponentProps<typeof CommandPrimitive.Input>
) {
  return (
    <div className="flex items-center gap-3 border-b px-4">
      <Search aria-hidden className="text-muted-foreground size-4 shrink-0" />
      <CommandPrimitive.Input
        className="placeholder:text-muted-foreground h-12 w-full bg-transparent text-base outline-none"
        {...props}
      />
    </div>
  );
}

export function CommandList({ children }: { children: ReactNode }) {
  return (
    <CommandPrimitive.List className="max-h-80 overflow-y-auto p-1">
      {children}
    </CommandPrimitive.List>
  );
}

export function CommandGroup(
  props: ComponentProps<typeof CommandPrimitive.Group>
) {
  return (
    <CommandPrimitive.Group
      className="[&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pt-2.5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-[13px]"
      {...props}
    />
  );
}

export function CommandItem(props: ComponentProps<typeof CommandPrimitive.Item>) {
  return (
    <CommandPrimitive.Item
      className="data-[selected=true]:bg-accent flex h-10 cursor-pointer items-center gap-3 rounded-sm px-3"
      {...props}
    />
  );
}
