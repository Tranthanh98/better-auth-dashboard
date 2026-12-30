import { useEffect, type ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { useAuth } from "../contexts/auth-context";
import { getLoginRedirect } from "../lib/config";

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
    <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
      <div className="bg-white p-8 rounded-lg shadow-md max-w-md text-center">
        <h1 className="text-xl font-semibold text-gray-900 mb-2">{title}</h1>
        <p className="text-gray-600 mb-6">{message}</p>
        <button
          onClick={onAction}
          className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
        >
          {action}
        </button>
      </div>
    </div>
  );
}

export function FullPageSpinner() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <div
        role="status"
        aria-label="Loading"
        className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"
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
      return (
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
