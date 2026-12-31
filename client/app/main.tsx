import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import {
  createBrowserRouter,
  createHashRouter,
  Navigate,
  useParams,
} from "react-router";
import { RouterProvider } from "react-router/dom";
import "./app.css";
import { AuthProvider } from "./contexts/auth-context";
import { config } from "./lib/config";
import { applyTheme } from "./lib/theme";
import DashboardLayout from "./routes/dashboard";
import AuditLogPage from "./routes/dashboard/audit-log";
import DashboardHome from "./routes/dashboard/dashboard.index";
import OrganizationDetailPage from "./routes/dashboard/organizations.$orgId";
import EditOrganizationPage from "./routes/dashboard/organizations.$orgId.edit";
import TeamDetailPage from "./routes/dashboard/organizations.$orgId.teams.$teamId";
import OrganizationsListPage from "./routes/dashboard/organizations.index";
import CreateOrganizationPage from "./routes/dashboard/organizations.new";
import CustomPage from "./routes/dashboard/pages.$pageId";
import UserDetailPage from "./routes/dashboard/users.$userId";
import UsersListPage from "./routes/dashboard/users.index";
import CreateUserPage from "./routes/dashboard/users.new";
import LoginPage from "./routes/login";

/** Keeps links from version 0.1 working, such as /admin/dashboard/users. */
function LegacyRedirect() {
  return <Navigate to={`/${useParams()["*"] ?? ""}`} replace />;
}

function ErrorPage() {
  return (
    <main className="p-8">
      <h1 className="text-xl font-semibold">Something went wrong</h1>
      <p className="text-muted-foreground mt-2">
        Reload the page to try again.
      </p>
    </main>
  );
}

function NotFoundPage() {
  return <p className="text-muted-foreground">This page does not exist.</p>;
}

const routes = [
  {
    errorElement: <ErrorPage />,
    children: [
      { path: "/login", element: <LoginPage /> },
      { path: "/dashboard/*", element: <LegacyRedirect /> },
      {
        path: "/",
        element: <DashboardLayout />,
        children: [
          { index: true, element: <DashboardHome /> },
          { path: "users", element: <UsersListPage /> },
          { path: "users/new", element: <CreateUserPage /> },
          { path: "users/:userId", element: <UserDetailPage /> },
          { path: "organizations", element: <OrganizationsListPage /> },
          { path: "organizations/new", element: <CreateOrganizationPage /> },
          {
            path: "organizations/:orgId",
            element: <OrganizationDetailPage />,
          },
          {
            path: "organizations/:orgId/edit",
            element: <EditOrganizationPage />,
          },
          {
            path: "organizations/:orgId/teams/:teamId",
            element: <TeamDetailPage />,
          },
          { path: "audit-log", element: <AuditLogPage /> },
          { path: "pages/:pageId", element: <CustomPage /> },
          { path: "*", element: <NotFoundPage /> },
        ],
      },
    ],
  },
];

const router = import.meta.env.VITE_DEMO
  ? createHashRouter(routes)
  : createBrowserRouter(routes, { basename: config.basePath || "/" });

applyTheme();
const root = createRoot(document.getElementById("root")!);
const renderApp = (key = 0) =>
  root.render(
    <StrictMode>
      <AuthProvider key={key}>
        <RouterProvider router={router} />
      </AuthProvider>
    </StrictMode>
  );
renderApp();

if (import.meta.env.VITE_DEMO) {
  let resetCount = 0;
  window.addEventListener("demo:reset", () => {
    void router.navigate("/", { replace: true });
    renderApp(++resetCount);
  });
}
