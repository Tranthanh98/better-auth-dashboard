import type { ReactNode } from "react";
import { useAccess } from "../contexts/auth-context";
import type { Access } from "../lib/dashboard-api";
import { SetupNotice } from "./setup-notice";

export type OrganizationAccess = NonNullable<Access["organizations"]>;

/** Renders the page only when the server supports organization management. */
export function RequireOrganizations({
  manage = false,
  children,
}: {
  manage?: boolean;
  children: (access: OrganizationAccess) => ReactNode;
}) {
  const access = useAccess();

  if (!access.hasPlugin) {
    return (
      <SetupNotice
        title="Add the dashboard plugin"
        message="Managing organizations needs the dashboard plugin on your Better Auth server. It also serves this dashboard, so you no longer need the Express adapter."
        code={`import { adminPanel } from "better-auth-panel/plugin";

plugins: [admin(), organization(), adminPanel()]`}
      />
    );
  }
  if (!access.organizations) {
    return (
      <SetupNotice
        title="Organizations are not enabled"
        message="Add the organization plugin to your Better Auth configuration to use this page."
        code={`import { organization } from "better-auth/plugins";

plugins: [admin(), organization(), adminPanel()]`}
      />
    );
  }
  if (manage && !access.organizations.canManage) {
    return (
      <p className="text-muted-foreground">
        Your role cannot change organizations.
      </p>
    );
  }
  return children(access.organizations);
}
