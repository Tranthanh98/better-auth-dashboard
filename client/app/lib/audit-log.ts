import type { AuditCategory, AuditLogEntry } from "./dashboard-api";

/**
 * Labels for the server's action names. They say what was attempted, because
 * failed actions are listed too. Unknown names are shown as they are.
 */
export const ACTION_LABELS: Record<string, string> = {
  "user.create": "Create user",
  "user.update": "Update user",
  "user.set-role": "Change role",
  "user.ban": "Ban user",
  "user.unban": "Unban user",
  "user.delete": "Delete user",
  "user.set-password": "Set password",
  "user.disable-two-factor": "Turn off two-factor",
  "user.unlock-two-factor": "Unlock two-factor",
  "user.delete-passkey": "Delete passkey",
  "user.disable-api-key": "Disable API key",
  "user.enable-api-key": "Enable API key",
  "user.delete-api-key": "Delete API key",
  "user.impersonate": "Start impersonating",
  "user.become-first-admin": "Become first admin",
  "user.stop-impersonating": "Stop impersonating",
  "user.revoke-session": "Revoke a session",
  "user.revoke-sessions": "Revoke all sessions",
  "user.export": "Export users",
  "user.run-action": "Run action",
  "page.run-action": "Run action",
  "page.export": "Export page",
  "organization.create": "Create organization",
  "organization.update": "Update organization",
  "organization.delete": "Delete organization",
  "organization.run-action": "Run action",
  "organization.update-member": "Update member",
  "organization.update-member-role": "Change member role",
  "organization.remove-member": "Remove member",
  "organization.invite": "Invite member",
  "organization.cancel-invitation": "Cancel invitation",
  "organization.create-team": "Create team",
  "organization.update-team": "Update team",
  "organization.delete-team": "Delete team",
  "organization.add-team-member": "Add team member",
  "organization.remove-team-member": "Remove team member",
  "audit-log.export": "Export audit log",
  "account.sign-in": "Sign in",
  "account.sign-in-failed": "Failed sign-in",
  "account.sign-up": "Sign up",
  "account.change-password": "Change password",
  "account.reset-password": "Reset password",
  "account.change-email": "Change email",
  "account.link": "Link sign-in method",
  "account.unlink": "Unlink sign-in method",
  "account.enable-two-factor": "Turn on two-factor",
  "account.disable-two-factor": "Turn off two-factor",
  "account.add-passkey": "Add passkey",
  "account.delete-passkey": "Delete passkey",
  "account.delete": "Delete own account",
};

export const CATEGORIES: { value: AuditCategory; label: string }[] = [
  { value: "admin", label: "Admin actions" },
  { value: "account", label: "Account events" },
];

const FILTER_ACTION_LABELS: Record<string, string> = {
  "user.run-action": "Run action (user)",
  "organization.run-action": "Run action (organization)",
  "page.run-action": "Run action (page)",
};

export function getCategoryActions(category: AuditCategory) {
  return Object.entries(ACTION_LABELS)
    .filter(
      ([action]) => action.startsWith("account.") === (category === "account")
    )
    .map(
      ([action, label]) =>
        [action, FILTER_ACTION_LABELS[action] ?? label] as const
    );
}

export const STATUS_LABELS: Record<AuditLogEntry["status"], string> = {
  success: "Success",
  failed: "Failed",
  started: "Result unknown",
};

export function getActionLabel(action: string) {
  return ACTION_LABELS[action] ?? action;
}

const DETAIL_LABELS: Record<string, string> = {
  apiKey: "API key",
  start: "starts with",
  fromEmail: "from",
  toEmail: "to",
  expiresInSeconds: "expires in seconds",
  impersonatedBy: "impersonated by",
};

/** One line, such as "member: a@example.com, role: member → admin". */
export function formatDetails(entry: AuditLogEntry) {
  const { from, to, ...rest } = entry.details ?? {};
  const isRoleChange = entry.action !== "audit-log.export" && to !== undefined;
  const parts = Object.entries(isRoleChange ? rest : (entry.details ?? {})).map(
    ([name, value]) =>
      `${DETAIL_LABELS[name] ?? name}: ${
        Array.isArray(value) ? value.join(", ") || "none" : value
      }`
  );
  if (isRoleChange) parts.push(`role: ${from ?? "none"} → ${to}`);
  if (entry.errorCode) parts.push(`error: ${entry.errorCode}`);
  return parts.join(", ");
}
