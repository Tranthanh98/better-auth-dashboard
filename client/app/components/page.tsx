import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";

export function PageHeader({
  title,
  detail,
  back,
  actions,
}: {
  title: string;
  detail?: ReactNode;
  back?: { to: string; label: string };
  actions?: ReactNode;
}) {
  return (
    <div className="grid gap-3">
      {back && (
        <Link
          to={back.to}
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 justify-self-start"
        >
          <ArrowLeft aria-hidden className="size-4" />
          {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight break-words">
            {title}
          </h1>
          {detail && <div className="text-muted-foreground">{detail}</div>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
    </div>
  );
}

/** An error message, with a way to try again if there is one. */
export function ErrorMessage({
  children,
  onRetry,
}: {
  children: ReactNode;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="border-destructive/40 bg-destructive/5 text-destructive flex flex-wrap items-center justify-between gap-3 rounded-md border px-4 py-2.5"
    >
      <span className="min-w-0 break-words">{children}</span>
      {onRetry && (
        <Button
          variant="outline"
          size="sm"
          onClick={onRetry}
          className="text-foreground"
        >
          Try again
        </Button>
      )}
    </div>
  );
}

/** An accessible status message after an action completes. */
export function StatusMessage({
  children,
  onDismiss,
}: {
  children: ReactNode;
  onDismiss?: () => void;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="bg-muted flex flex-wrap items-center justify-between gap-3 rounded-md border px-4 py-2.5"
    >
      <span className="min-w-0 break-words">{children}</span>
      {onDismiss && (
        <Button variant="outline" size="sm" onClick={onDismiss}>
          Dismiss
        </Button>
      )}
    </div>
  );
}

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <p role="status" className="text-muted-foreground px-4 py-8 text-center">
      {label}…
    </p>
  );
}
