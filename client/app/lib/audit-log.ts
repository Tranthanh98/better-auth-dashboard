import type { AuditLogEntry } from "./dashboard-api";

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
  "user.impersonate": "Start impersonating",
  "user.become-first-admin": "Become first admin",
  "user.stop-impersonating": "Stop impersonating",
  "user.revoke-session": "Revoke a session",
  "user.revoke-sessions": "Revoke all sessions",
  "organization.create": "Create organization",
  "organization.update": "Update organization",
  "organization.delete": "Delete organization",
  "organization.update-member-role": "Change member role",
  "organization.remove-member": "Remove member",
  "organization.invite": "Invite member",
  "organization.cancel-invitation": "Cancel invitation",
  "audit-log.export": "Export audit log",
};

export const STATUS_LABELS: Record<AuditLogEntry["status"], string> = {
  success: "Success",
  failed: "Failed",
  started: "Result unknown",
};

export function getActionLabel(action: string) {
  return ACTION_LABELS[action] ?? action;
}

const DETAIL_LABELS: Record<string, string> = {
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
