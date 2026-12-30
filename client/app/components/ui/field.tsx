import { useId, type ReactNode } from "react";

interface ControlProps {
  id: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
}

/** A label, its control and an optional hint or error. */
export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  children: (props: ControlProps) => ReactNode;
}) {
  const id = useId();
  const message = error || hint;
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      {children({
        id,
        ...(message ? { "aria-describedby": `${id}-message` } : {}),
        ...(error ? { "aria-invalid": true } : {}),
      })}
      {message && (
        <p
          id={`${id}-message`}
          className={error ? "text-destructive" : "text-muted-foreground"}
        >
          {message}
        </p>
      )}
    </div>
  );
}
