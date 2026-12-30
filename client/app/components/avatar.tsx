import { cn } from "@/lib/utils";

/** A picture or initials. Decorative: the name is always next to it. */
export function Avatar({
  name,
  image,
  className,
}: {
  name: string;
  image?: string | null;
  className?: string;
}) {
  const initials = name
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join("");
  const classes = cn("size-7 shrink-0 rounded-md", className);
  return image ? (
    <img src={image} alt="" className={cn(classes, "object-cover")} />
  ) : (
    <span
      aria-hidden
      className={cn(
        classes,
        "bg-accent grid place-items-center font-mono text-xs font-normal"
      )}
    >
      {initials}
    </span>
  );
}
