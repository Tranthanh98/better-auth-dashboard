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
  required,
  children,
}: {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  required?: boolean;
  children: (props: ControlProps) => ReactNode;
}) {
  const id = useId();
  const message = error || hint;
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="font-medium break-words">
        {label}
        {required && (
          <span aria-hidden="true" className="text-destructive">
            {" "}
            *
          </span>
        )}
      </label>
      {children({
        id,
        ...(message ? { "aria-describedby": `${id}-message` } : {}),
        ...(error ? { "aria-invalid": true } : {}),
      })}
      {message && (
        <p
          id={`${id}-message`}
          className={
            error
              ? "text-destructive break-words"
              : "text-muted-foreground break-words"
          }
        >
          {message}
        </p>
      )}
    </div>
  );
}
