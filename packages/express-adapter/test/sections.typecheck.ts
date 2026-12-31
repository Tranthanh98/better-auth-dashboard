import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { admin, organization } from "better-auth/plugins";
import {
  adminDashboard,
  adminPanel,
  organizationSection,
  userSection,
  type AdminDashboardOptions,
  type AdminPanelOptions,
  type OrganizationSectionLoadContext,
  type SectionCell,
  type SectionResult,
  type SectionRow,
  type UserSectionLoadContext,
} from "../src/plugin/index.js";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
type Expect<T extends true> = T;
type IsAny<T> = 0 extends 1 & T ? true : false;

// SectionRow default generic allows arbitrary column keys; scoped K restricts keys.
type _DefaultRow = Expect<
  Equal<SectionRow, { [x: string]: SectionCell | undefined }>
>;
type _ScopedRow = Expect<
  Equal<
    SectionRow<"invoice" | "amount">,
    { invoice?: SectionCell; amount?: SectionCell }
  >
>;

// Inferred rows check keys against `columns`.
const billingSection = userSection({
  id: "billing",
  label: "Billing",
  description: "Subscription and invoices",
  roles: ["admin", "support"],
  empty: "No invoices yet.",
  columns: {
    invoice: "Invoice",
    amount: "Amount",
    paidAt: "Paid",
    active: "Active",
    big: "Big",
    org: "Org",
    link: "Link",
  },
  load: async ({ user, admin: actingAdmin, context }) => {
    type _Ctx = [
      Expect<Equal<typeof user.id, string>>,
      Expect<Equal<typeof actingAdmin.id, string>>,
      Expect<Equal<typeof actingAdmin.role, string | null>>,
      Expect<Equal<typeof context, UserSectionLoadContext["context"]>>,
    ];
    return {
      fields: [
        { label: "Plan", value: "Pro" },
        { label: "Credits", value: 120 },
        { label: "Big", value: 9007199254740993n },
        { label: "Active", value: true },
        { label: "Renews", value: new Date() },
        { label: "Stripe", value: { text: "cus_123", href: "https://dashboard.stripe.com" } },
      ],
      rows: [
        {
          invoice: "INV-1",
          amount: 49,
          paidAt: new Date(),
          active: true,
          big: 42n,
          org: { text: "Acme", organizationId: "o1" },
          link: { text: "PDF", href: "https://example.com/inv/1" },
        },
        {
          invoice: "INV-2",
          amount: null,
          paidAt: undefined,
        },
      ],
    };
  },
});

const usageSection = organizationSection({
  id: "usage",
  label: "Usage",
  load: async ({ organization: org, admin: actingAdmin, context }) => {
    type _Ctx = [
      Expect<Equal<typeof org.id, string>>,
      Expect<Equal<typeof org.metadata, Record<string, unknown> | null>>,
      Expect<Equal<typeof actingAdmin.email, string>>,
      Expect<Equal<typeof context, OrganizationSectionLoadContext["context"]>>,
    ];
    if (!org.metadata) return null;
    return {
      fields: [{ label: "Seats", value: 10 }],
    };
  },
});

// Wrong column key is a TypeScript error when inferred (direct literal and .map()).
userSection({
  id: "wrong-key",
  label: "Wrong key",
  // @ts-expect-error unknown column key "typo" is missing in columns
  columns: { invoice: "Invoice", amount: "Amount" },
  load: async () => ({
    rows: [
      {
        invoice: "INV-1",
        typo: 123,
      },
    ],
  }),
});

declare const sampleItems: { id: string }[];
organizationSection({
  id: "wrong-key-map",
  label: "Wrong key map",
  // @ts-expect-error unknown column key "extra" is missing in columns
  columns: { invoice: "Invoice" },
  load: async () => ({
    rows: sampleItems.map((item) => ({
      invoice: item.id,
      extra: 1,
    })),
  }),
});

// Returning null or undefined hides the section.
userSection({
  id: "nullable",
  label: "Nullable",
  load: () => null,
});

userSection({
  id: "voidable",
  label: "Voidable",
  load: () => undefined,
});

// Disallowed result combinations fail type-checking.
userSection({
  id: "bad-result",
  label: "Bad result",
  // @ts-expect-error cannot return both fields and error
  load: async () => ({ fields: [{ label: "A", value: 1 }], error: "nope" }),
});

userSection({
  id: "bad-link-cell",
  label: "Bad link cell",
  // @ts-expect-error cannot specify both userId and href
  load: async () => ({
    fields: [
      {
        label: "Bad",
        value: { text: "Alice", userId: "u1", href: "/users" },
      },
    ],
  }),
});

// Calling the app's own auth.api inside `load` with `: Promise<SectionResult>` avoids TS7022
// and keeps `auth` and `auth.$Infer.Session` strongly typed.
const auth = betterAuth({
  secret: "test-secret-3f9a1c7e5b2d8f6a4c0e9b7d",
  database: memoryAdapter({}),
  plugins: [
    admin(),
    organization(),
    adminPanel({
      sections: [
        billingSection,
        usageSection,
        userSection({
          id: "sessions-count",
          label: "Sessions",
          load: async ({ user }): Promise<SectionResult> => {
            const listed = await auth.api.listUserSessions({
              body: { userId: user.id },
              headers: new Headers(),
            });
            return {
              fields: [{ label: "Active sessions", value: listed.sessions.length }],
            };
          },
        }),
      ],
    }),
  ],
});

type _AuthIsNotAny = Expect<Equal<IsAny<typeof auth>, false>>;
type _ApiIsNotAny = Expect<Equal<IsAny<typeof auth.api>, false>>;
type _SessionIsNotAny = Expect<
  Equal<IsAny<(typeof auth.$Infer)["Session"]>, false>
>;
type _SessionUserEmail = Expect<
  Equal<(typeof auth.$Infer)["Session"]["user"]["email"], string>
>;

// Deprecated adminDashboard() accepts sections as well.
const deprecatedOptions: AdminDashboardOptions = {
  sections: [
    userSection({
      id: "legacy-section",
      label: "Legacy",
      load: async () => ({ fields: [{ label: "Ok", value: true }] }),
    }),
  ],
};
const panelOptions: AdminPanelOptions = deprecatedOptions;
const deprecatedAuth = betterAuth({
  secret: "test-secret-3f9a1c7e5b2d8f6a4c0e9b7d",
  database: memoryAdapter({}),
  plugins: [admin(), adminDashboard(panelOptions)],
});
type _DeprecatedAuthIsNotAny = Expect<
  Equal<IsAny<typeof deprecatedAuth>, false>
>;

void auth;
void deprecatedAuth;
