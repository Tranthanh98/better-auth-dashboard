import { useId, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Card({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="card"
      className={cn("bg-card min-w-0 overflow-hidden rounded-lg border", className)}
      {...props}
    />
  );
}

/** A card with a title bar. */
export function Panel({
  title,
  aside,
  className,
  children,
}: {
  title: string;
  aside?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className={cn(
        "bg-card flex min-w-0 flex-col overflow-hidden rounded-lg border",
        className
      )}
    >
      <div className="bg-muted flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b px-4 py-1.5">
        <h2 id={id} className="font-medium">
          {title}
        </h2>
        {aside && <div className="text-muted-foreground text-[13px]">{aside}</div>}
      </div>
      {children}
    </section>
  );
}
