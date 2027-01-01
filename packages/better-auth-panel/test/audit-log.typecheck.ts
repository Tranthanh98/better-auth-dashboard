import type { AuthContext } from "better-auth";
import {
  adminPanel,
  type AuditLogActionName,
  type AuditLogCategory,
  type AuditLogEntryContext,
  type AuditLogEntryHandler,
  type AuditLogEntryStatus,
  type AuditLogHookEntry,
  type AuditLogOptions,
} from "../src/plugin/index.js";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
type Expect<T extends true> = T;

const handler: AuditLogEntryHandler = async (entry, ctx) => {
  type _Checks = [
    Expect<Equal<typeof entry, AuditLogHookEntry>>,
    Expect<Equal<typeof ctx, AuditLogEntryContext>>,
    Expect<Equal<typeof entry.category, AuditLogCategory>>,
    Expect<Equal<typeof entry.status, AuditLogEntryStatus>>,
    Expect<Equal<typeof entry.action, AuditLogActionName>>,
    Expect<Equal<typeof entry.createdAt, Date>>,
    Expect<Equal<typeof entry.lastAt, Date>>,
    Expect<Equal<typeof entry.details, Record<string, unknown> | null>>,
    Expect<Equal<typeof entry.attempts, number>>,
    Expect<Equal<typeof ctx.context, AuthContext>>,
  ];

  if (entry.action === "user.disable-two-factor" && entry.status === "success") {
    void entry.targetLabel;
  }
  if (entry.action === "account.sign-in-failed" && entry.attempts >= 10) {
    void entry.actorLabel;
  }
};

const options: AuditLogOptions = {
  accountEvents: true,
  onEntry: handler,
};

const plugin = adminPanel({
  auditLog: {
    ...options,
    onEntry: (entry) => {
      type _InferredEntry = Expect<Equal<typeof entry, AuditLogHookEntry>>;
      void entry.id;
    },
  },
});

void plugin;
