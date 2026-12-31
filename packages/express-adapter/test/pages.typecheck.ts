import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { admin, organization } from "better-auth/plugins";
import {
  adminDashboard,
  adminPanel,
  customPage,
  menuLink,
  type AdminDashboardOptions,
  type AdminPanelOptions,
  type PageCell,
  type PageLoadContext,
  type PageResult,
  type PageRow,
} from "../src/plugin/index.js";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
type Expect<T extends true> = T;
type IsAny<T> = 0 extends 1 & T ? true : false;

// PageResult default generic allows arbitrary column keys; scoped K restricts keys.
type _DefaultRow = Expect<
  Equal<PageRow, { [x: string]: PageCell | undefined }>
>;
type _ScopedRow = Expect<
  Equal<
    PageRow<"customer" | "amount">,
    { customer?: PageCell; amount?: PageCell }
  >
>;

// Inferred rows check keys against `columns`.
const paymentsPage = customPage({
  id: "payments",
  label: "Payments",
  description: "Recent payments",
  roles: ["admin", "support"],
  search: "Search by email",
  columns: {
    customer: "Customer",
    amount: "Amount",
    paidAt: "Paid",
    active: "Active",
    big: "Big",
    org: "Org",
    invoice: "Invoice",
  },
  load: async ({ admin: actingAdmin, search, page, pageSize, context }) => {
    type _Ctx = [
      Expect<Equal<typeof actingAdmin.id, string>>,
      Expect<Equal<typeof actingAdmin.name, string>>,
      Expect<Equal<typeof actingAdmin.email, string>>,
      Expect<Equal<typeof actingAdmin.role, string | null>>,
      Expect<Equal<typeof search, string>>,
      Expect<Equal<typeof page, number>>,
      Expect<Equal<typeof pageSize, number>>,
      Expect<Equal<typeof context, PageLoadContext["context"]>>,
    ];
    return {
      stats: [
        { label: "Revenue", value: "$1,200" },
        { label: "Count", value: 42 },
        { label: "Volume", value: 9007199254740993n },
      ],
      rows: [
        {
          customer: { text: "alice@example.com", userId: "u1" },
          amount: 100,
          paidAt: new Date(),
          active: true,
          big: 42n,
          org: { text: "Acme", organizationId: "o1" },
          invoice: { text: "PDF", href: "https://example.com/inv/1" },
        },
        {
          customer: "plain",
          amount: null,
          paidAt: undefined,
        },
      ],
      total: 2,
    };
  },
});

// Wrong column key is a TypeScript error when inferred (direct literal and .map()).
customPage({
  id: "wrong-key",
  label: "Wrong key",
  // @ts-expect-error unknown column key "typo" is missing in columns
  columns: { customer: "Customer", amount: "Amount" },
  load: async () => ({
    rows: [
      {
        customer: "Alice",
        typo: 123,
      },
    ],
  }),
});

declare const sampleItems: { email: string }[];
customPage({
  id: "wrong-key-map",
  label: "Wrong key map",
  // @ts-expect-error unknown column key "extra" is missing in columns
  columns: { customer: "Customer", amount: "Amount" },
  load: async () => ({
    rows: sampleItems.map((item) => ({
      customer: item.email,
      extra: 1,
    })),
  }),
});

// Stats-only page without columns compiles.
customPage({
  id: "stats-only",
  label: "Stats only",
  load: async () => ({
    stats: [{ label: "Total", value: 5 }],
  }),
});

// Disallowed result combinations fail type-checking.
customPage({
  id: "bad-result",
  label: "Bad result",
  columns: { name: "Name" },
  // @ts-expect-error cannot return both rows and error
  load: async () => ({ rows: [{ name: "a" }], error: "nope" }),
});

customPage({
  id: "bad-link-cell",
  label: "Bad link cell",
  columns: { target: "Target" },
  // @ts-expect-error cannot specify both userId and href
  load: async () => ({
    rows: [
      {
        target: { text: "Alice", userId: "u1", href: "/users" },
      },
    ],
  }),
});

// Calling the app's own auth.api inside `load` with `: Promise<PageResult>` avoids TS7022
// and keeps `auth` and `auth.$Infer.Session` strongly typed.
const auth = betterAuth({
  secret: "test-secret-3f9a1c7e5b2d8f6a4c0e9b7d",
  database: memoryAdapter({}),
  plugins: [
    admin(),
    organization(),
    adminPanel({
      pages: [
        paymentsPage,
        customPage({
          id: "users-summary",
          label: "Users summary",
          search: true,
          columns: { email: "Email", name: "Name" },
          load: async ({ page, pageSize }): Promise<PageResult> => {
            const listed = await auth.api.listUsers({
              query: { limit: pageSize, offset: (page - 1) * pageSize },
              headers: new Headers(),
            });
            return {
              stats: [{ label: "Users", value: listed.total }],
              rows: listed.users.map((u) => ({
                email: { text: u.email, userId: u.id },
                name: u.name,
              })),
              total: listed.total,
            };
          },
        }),
        menuLink({
          label: "Stripe",
          href: "https://dashboard.stripe.com",
          roles: ["admin"],
        }),
        menuLink({
          label: "Billing",
          href: "/billing",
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

// Deprecated adminDashboard() accepts pages as well.
const deprecatedOptions: AdminDashboardOptions = {
  pages: [
    customPage({
      id: "legacy-page",
      label: "Legacy",
      columns: { item: "Item" },
      load: async () => ({ rows: [{ item: "ok" }] }),
    }),
    menuLink({ label: "Docs", href: "/docs" }),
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
