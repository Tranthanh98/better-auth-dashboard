import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { admin, organization } from "better-auth/plugins";
import defaultExport, {
  betterAuthAdmin,
  type BetterAuthAdminOptions,
} from "better-auth-admin";
import {
  adminDashboard,
  adminPanel,
  customPage,
  menuLink,
  organizationAction,
  userAction,
  type ActionResult,
  type AdminDashboardOptions,
  type AdminDashboardPlugin,
  type AdminPanelOptions,
  type AdminPanelPlugin,
  type PageResult,
} from "better-auth-admin/plugin";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
type Expect<T extends true> = T;

type _OptionAlias = Expect<Equal<AdminDashboardOptions, AdminPanelOptions>>;
type _PluginAlias = Expect<Equal<AdminDashboardPlugin, AdminPanelPlugin>>;

const adapterOptions: BetterAuthAdminOptions = {
  authUrl: "http://localhost:3000",
};
void betterAuthAdmin(adapterOptions);
void defaultExport(adapterOptions);

const options: AdminDashboardOptions = {
  actions: [
    userAction({
      id: "refund",
      label: "Refund",
      fields: {
        amount: { type: "number" },
        reason: { type: ["duplicate", "fraud"], required: false },
      },
      run: async ({ user, input }): Promise<ActionResult> => {
        type _Checks = [
          Expect<Equal<typeof input.amount, number>>,
          Expect<Equal<typeof input.reason, "duplicate" | "fraud" | null>>,
          Expect<Equal<typeof user.email, string>>,
        ];
        // @ts-expect-error unknown field
        void input.missing;
        return { message: `${user.email}: ${input.amount}` };
      },
    }),
    organizationAction({
      id: "sync",
      label: "Sync",
      fields: { force: { type: "boolean" } },
      run: async ({ organization: org, input }): Promise<ActionResult> => {
        type _Checks = [
          Expect<Equal<typeof input.force, boolean>>,
          Expect<Equal<typeof org.name, string>>,
        ];
        return { message: org.name };
      },
    }),
  ],
  pages: [
    customPage({
      id: "payments",
      label: "Payments",
      columns: { customer: "Customer", amount: "Amount" },
      load: async ({ page, pageSize }): Promise<PageResult> => ({
        stats: [{ label: "Page", value: page }],
        rows: [{ customer: "Alice", amount: pageSize }],
        total: 1,
      }),
    }),
    menuLink({ label: "Stripe", href: "https://dashboard.stripe.com" }),
  ],
};

const pluginFromDashboard: AdminDashboardPlugin = adminDashboard(options);
const pluginFromPanel: AdminPanelPlugin = adminPanel(options);

const auth = betterAuth({
  secret: "test-secret-3f9a1c7e5b2d8f6a4c0e9b7d",
  database: memoryAdapter({}),
  plugins: [admin(), organization(), pluginFromDashboard],
});

void auth;
void pluginFromPanel;
