import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { admin, organization } from "better-auth/plugins";
import * as z from "zod";
import {
  adminDashboard,
  adminPanel,
  organizationAction,
  userAction,
  type ActionResult,
  type AdminDashboardOptions,
  type AdminDashboardPlugin,
  type AdminPanelOptions,
  type AdminPanelPlugin,
} from "../src/plugin/index.js";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
type Expect<T extends true> = T;
type IsAny<T> = 0 extends 1 & T ? true : false;

// Inferred input types for every field type, optional fields, and unknown keys.
const typedUserAction = userAction({
  id: "refund",
  label: "Refund",
  fields: {
    amount: {
      type: "number",
      audit: true,
      validator: { input: z.number().min(1) },
    },
    note: { type: "string", multiline: true, required: false },
    notify: { type: "boolean" },
    expiresAt: { type: "date", required: false },
    reason: { type: ["duplicate", "fraud", "other"], required: false },
    tier: { type: ["basic", "pro"] },
  },
  isAvailable: ({ user, admin: actingAdmin }) => {
    const _id: string = user.id;
    const _adminEmail: string = actingAdmin.email;
    return Boolean(_id && _adminEmail && user.stripeCustomerId);
  },
  run: async ({
    user,
    input,
    admin: actingAdmin,
    runId,
  }): Promise<ActionResult> => {
    type _Checks = [
      Expect<Equal<typeof input.amount, number>>,
      Expect<Equal<typeof input.note, string | null>>,
      Expect<Equal<typeof input.notify, boolean>>,
      Expect<Equal<typeof input.expiresAt, Date | null>>,
      Expect<
        Equal<typeof input.reason, "duplicate" | "fraud" | "other" | null>
      >,
      Expect<Equal<typeof input.tier, "basic" | "pro">>,
      Expect<Equal<typeof runId, string>>,
      Expect<Equal<typeof actingAdmin.role, string | null>>,
      Expect<Equal<typeof user.email, string>>,
    ];
    // @ts-expect-error unknown field name
    void input.unknownField;
    // @ts-expect-error amount is number, not string
    const _wrongAmount: string = input.amount;
    // @ts-expect-error note may be null
    const _wrongNote: string = input.note;
    void _wrongAmount;
    void _wrongNote;
    return { message: `Refunded ${input.amount}` };
  },
});

const noFieldsAction = userAction({
  id: "resend-welcome",
  label: "Resend welcome",
  run: async ({ input }): Promise<ActionResult> => {
    // @ts-expect-error no fields defined on this action
    void input.anything;
  },
});

const typedOrgAction = organizationAction({
  id: "change-plan",
  label: "Change plan",
  fields: {
    plan: { type: ["free", "pro", "enterprise"] },
    seats: { type: "number", required: false },
  },
  isAvailable: ({ organization: org }) =>
    Boolean(org.id && org.slug && org.metadata?.stripeCustomerId),
  run: async ({ organization: org, input }): Promise<ActionResult> => {
    const _stripeId: unknown = org.metadata?.stripeCustomerId;
    void _stripeId;
    type _Checks = [
      Expect<Equal<typeof org.name, string>>,
      Expect<Equal<typeof org.metadata, Record<string, unknown> | null>>,
      Expect<Equal<IsAny<typeof org.metadata>, false>>,
      Expect<Equal<typeof org.customExtraField, unknown>>,
      Expect<Equal<IsAny<typeof org.customExtraField>, false>>,
      Expect<Equal<typeof input.plan, "free" | "pro" | "enterprise">>,
      Expect<Equal<typeof input.seats, number | null>>,
    ];
    // @ts-expect-error unknown field on organization action
    void input.nonexistent;
    if (input.plan === "enterprise") return { error: "Contact sales" };
    return { message: `Changed ${org.name} to ${input.plan}` };
  },
});

// Calling the app's own auth.api inside run with Promise<ActionResult> compiles without making auth any.
const auth = betterAuth({
  secret: "test-secret-3f9a1c7e5b2d8f6a4c0e9b7d",
  database: memoryAdapter({}),
  plugins: [
    admin(),
    organization(),
    adminPanel({
      actions: [
        typedUserAction,
        noFieldsAction,
        typedOrgAction,
        userAction({
          id: "revoke-sessions",
          label: "Revoke sessions",
          run: async ({ user }): Promise<ActionResult> => {
            await auth.api.revokeUserSessions({
              body: { userId: user.id },
              headers: new Headers(),
            });
            return { message: "Revoked" };
          },
        }),
        organizationAction({
          id: "check-org",
          label: "Check org",
          run: async ({ organization: org }): Promise<ActionResult> => {
            const listed = await auth.api.listUsers({
              query: { limit: 1 },
              headers: new Headers(),
            });
            return { message: `${org.name}: ${listed.total}` };
          },
        }),
      ],
    }),
  ],
});

type _AuthIsNotAny = Expect<Equal<IsAny<typeof auth>, false>>;
type _ApiIsNotAny = Expect<Equal<IsAny<typeof auth.api>, false>>;
type _ListUsersIsNotAny = Expect<
  Equal<IsAny<typeof auth.api.listUsers>, false>
>;

// Calling auth.api inside run without an explicit return type also keeps auth strongly typed
// when run returns a literal ActionResult; with Promise<ActionResult> it works even when
// returning data derived from auth.api.
const authInferredRun = betterAuth({
  secret: "test-secret-3f9a1c7e5b2d8f6a4c0e9b7d",
  database: memoryAdapter({}),
  plugins: [
    admin(),
    adminPanel({
      actions: [
        userAction({
          id: "inferred",
          label: "Inferred",
          run: async ({ user }) => {
            await authInferredRun.api.revokeUserSessions({
              body: { userId: user.id },
              headers: new Headers(),
            });
            return { message: "Done" };
          },
        }),
      ],
    }),
  ],
});
type _InferredAuthIsNotAny = Expect<
  Equal<IsAny<typeof authInferredRun>, false>
>;
void authInferredRun;

// Disallowed option combinations fail type-checking.
userAction({
  id: "bad-multiline",
  label: "Bad",
  fields: {
    // @ts-expect-error multiline is only allowed on string fields
    count: { type: "number", multiline: true },
  },
  run: async (): Promise<ActionResult> => {},
});

userAction({
  id: "bad-result",
  label: "Bad result",
  // @ts-expect-error cannot return both message and error
  run: async (): Promise<ActionResult> => ({ message: "ok", error: "bad" }),
});

// Deprecated adminDashboard() and its type aliases preserve full type inference.
type _DeprecatedOptionAlias = Expect<
  Equal<AdminDashboardOptions, AdminPanelOptions>
>;
type _DeprecatedPluginAlias = Expect<
  Equal<AdminDashboardPlugin, AdminPanelPlugin>
>;
const deprecatedOptions: AdminDashboardOptions = {
  actions: [
    userAction({
      id: "legacy-check",
      label: "Legacy check",
      fields: { amount: { type: "number" } },
      run: async ({ input }): Promise<ActionResult> => {
        type _Amount = Expect<Equal<typeof input.amount, number>>;
        return { message: String(input.amount) };
      },
    }),
  ],
};
const deprecatedPlugin: AdminDashboardPlugin =
  adminDashboard(deprecatedOptions);
const deprecatedAuth = betterAuth({
  secret: "test-secret-3f9a1c7e5b2d8f6a4c0e9b7d",
  database: memoryAdapter({}),
  plugins: [admin(), deprecatedPlugin],
});
type _DeprecatedAuthIsNotAny = Expect<
  Equal<IsAny<typeof deprecatedAuth>, false>
>;

void auth;
void deprecatedAuth;
