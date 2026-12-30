import { useEffect, useState, type ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { ErrorMessage } from "@/components/page";
import { Button } from "@/components/ui/button";
import { FirstAdminSetup } from "./first-admin-setup";
import { useAuth } from "../contexts/auth-context";
import { getLoginRedirect } from "../lib/config";
import { getErrorMessage } from "../lib/hooks";

function Notice({
  title,
  message,
  action,
  onAction,
}: {
  title: string;
  message: string;
  action: string;
  onAction: () => void;
}) {
  return (
    <main className="grid min-h-screen place-items-center p-4">
      <div className="grid max-w-md justify-items-center gap-2 text-center">
        <h1 className="text-xl font-semibold">{title}</h1>
        <p className="text-muted-foreground mb-3">{message}</p>
        <Button onClick={onAction}>{action}</Button>
      </div>
    </main>
  );
}

/** A regular user cannot open the dashboard, but the admin can go back. */
function ImpersonationNotice({ email }: { email: string }) {
  const { stopImpersonating } = useAuth();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <Notice
        title="You are impersonating a user"
        message={`You are signed in as ${email}, who cannot open this dashboard.`}
        action="Stop impersonating"
        onAction={() =>
          void stopImpersonating().catch((err) => setError(getErrorMessage(err)))
        }
      />
      {error && (
        <div className="fixed inset-x-4 bottom-4">
          <ErrorMessage>{error}</ErrorMessage>
        </div>
      )}
    </>
  );
}

export function FullPageSpinner() {
  return (
    <div className="grid min-h-screen place-items-center">
      <div
        role="status"
        aria-label="Loading"
        className="border-foreground size-6 animate-spin rounded-full border-2 border-t-transparent"
      />
    </div>
  );
}

function ExternalRedirect({ url }: { url: string }) {
  useEffect(() => window.location.replace(url), [url]);
  return <FullPageSpinner />;
}

export function RequireAdmin({ children }: { children: ReactNode }) {
  const { state, refresh, logout } = useAuth();
  const location = useLocation();

  switch (state.status) {
    case "loading":
      return <FullPageSpinner />;
    case "signed-out": {
      const loginUrl = getLoginRedirect();
      if (loginUrl) return <ExternalRedirect url={loginUrl} />;
      return <Navigate to="/login" state={{ from: location }} replace />;
    }
    case "denied":
      return state.impersonated ? (
        <ImpersonationNotice email={state.impersonated} />
      ) : state.setupRole ? (
        <FirstAdminSetup role={state.setupRole} />
      ) : (
        <Notice
          title="Access denied"
          message="Your account does not have access to this dashboard."
          action="Sign out"
          onAction={logout}
        />
      );
    case "error":
      return (
        <Notice
          title="Could not load the dashboard"
          message={state.message}
          action="Try again"
          onAction={refresh}
        />
      );
    case "ready":
      return children;
  }
}
