import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function Table({ className, ...props }: ComponentProps<"table">) {
  return (
    <div className="overflow-x-auto">
      <table
        data-slot="table"
        className={cn("w-full whitespace-nowrap", className)}
        {...props}
      />
    </div>
  );
}

export function TableHeader(props: ComponentProps<"thead">) {
  return <thead className="bg-muted text-muted-foreground" {...props} />;
}

export function TableBody(props: ComponentProps<"tbody">) {
  return <tbody {...props} />;
}

export function TableRow({ className, ...props }: ComponentProps<"tr">) {
  return <tr className={cn("group/row relative", className)} {...props} />;
}

export function TableHead({ className, ...props }: ComponentProps<"th">) {
  return (
    <th
      scope="col"
      className={cn("h-10 px-4 text-left text-[13px] font-normal", className)}
      {...props}
    />
  );
}

export function TableCell({ className, ...props }: ComponentProps<"td">) {
  return <td className={cn("h-11 border-t px-4", className)} {...props} />;
}

export function TableMessage({
  columns,
  children,
}: ComponentProps<"td"> & { columns: number }) {
  return (
    <tr>
      <td
        colSpan={columns}
        className="text-muted-foreground h-32 border-t px-4 text-center whitespace-normal"
      >
        {children}
      </td>
    </tr>
  );
}
