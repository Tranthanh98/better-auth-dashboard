import { cn } from "@/lib/utils";

/** A row of buttons of which one is selected. */
export function Segmented<Value extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: Value; label: string }[];
  value: Value;
  onChange: (value: Value) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex max-w-full divide-x overflow-x-auto rounded-md border"
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={cn(
            "text-muted-foreground hover:text-foreground h-8.5 px-3.5 whitespace-nowrap focus-visible:-outline-offset-2",
            option.value === value && "bg-accent text-foreground font-medium"
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
