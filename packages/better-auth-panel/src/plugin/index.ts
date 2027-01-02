import { BetterAuthError, type BetterAuthPlugin } from "better-auth";
import { createAuthEndpoint } from "better-auth/api";
import type { OrganizationOptions } from "better-auth/plugins/organization";
import { defaultRoles } from "better-auth/plugins/organization/access";
import {
  createAccessMiddleware,
  getAdminOptions,
  getPluginOptions,
  getRolePowers,
  getUserRoles,
  hasMorePower,
} from "./access.js";
import {
  createActionEndpoints,
  createActionRegistry,
  organizationAction,
  userAction,
  validateActionsContext,
  type ActionAdmin,
  type ActionDefinition,
  type ActionField,
  type ActionFields,
  type ActionFieldValidator,
  type ActionOrganization,
  type ActionResult,
  type ActionUser,
  type InferActionInput,
  type OrganizationActionAvailabilityContext,
  type OrganizationActionContext,
  type OrganizationActionOptions,
  type UserActionAvailabilityContext,
  type UserActionContext,
  type UserActionOptions,
} from "./actions.js";
import { createAccountEventListener } from "./account-events.js";
import {
  analyticsSchema,
  createAnalyticsEndpoints,
  createAnalyticsListener,
  hasCountrySource,
  resolveAnalyticsOptions,
  type AnalyticsOptions,
} from "./analytics.js";
import {
  auditLogSchema,
  createAuditLogEndpoints,
  createAuditLogRecorder,
  resolveAuditLogOptions,
  type AccountEventOptions,
  type AuditLogActionName,
  type AuditLogCategory,
  type AuditLogEntryContext,
  type AuditLogEntryHandler,
  type AuditLogEntryStatus,
  type AuditLogHookEntry,
  type AuditLogOptions,
} from "./audit-log.js";
import { auditActions } from "./audit-actions.js";
import {
  createCustomFieldEndpoints,
  getAllCustomFieldDefinitions,
  validateEditableFields,
  validateEditableFieldsOption,
  type EditableFieldsOptions,
} from "./custom-fields.js";
import { attachMiddleware } from "./endpoint-middleware.js";
import { createFirstAdminEndpoints, SETUP_PATH } from "./first-admin.js";
import { createOrganizationEndpoints } from "./organization-endpoints.js";
import { getCreatorRole } from "./organization-store.js";
import { createOverviewEndpoints } from "./overview.js";
import {
  createPageEndpoints,
  createPageRegistry,
  customPage,
  menuLink,
  pageRowAction,
  validatePagesContext,
  type CustomPageDefinition,
  type CustomPageOptions,
  type InferPageFilters,
  type MenuLinkDefinition,
  type MenuLinkOptions,
  type PageAdmin,
  type PageCell,
  type PageCellLink,
  type PageColumns,
  type PageDefinition,
  type PageExportOptions,
  type PageFilterDefinition,
  type PageFilterOption,
  type PageFilters,
  type PageLoadContext,
  type PageResult,
  type PageRow,
  type PageRowActionContext,
  type PageRowActionDefinition,
  type PageRowActionOptions,
  type PageRowWithActions,
  type PageStat,
} from "./pages.js";
import { createRequestTracker } from "./request-tracker.js";
import { createRoleGuard, guardedActions } from "./role-guard.js";
import {
  createSectionEndpoints,
  createSectionRegistry,
  organizationSection,
  userSection,
  validateSectionsContext,
  type OrganizationSectionDefinition,
  type OrganizationSectionLoadContext,
  type OrganizationSectionOptions,
  type SectionAdmin,
  type SectionCell,
  type SectionCellLink,
  type SectionColumns,
  type SectionDefinition,
  type SectionField,
  type SectionOrganization,
  type SectionResult,
  type SectionRow,
  type SectionUser,
  type UserSectionDefinition,
  type UserSectionLoadContext,
  type UserSectionOptions,
} from "./sections.js";
import { createTeamEndpoints } from "./team-endpoints.js";
import {
  createUserSecurityEndpoints,
  twoFactorFieldGuard,
} from "./user-security.js";
import { validateTheme, type ThemeOptions } from "./theme.js";
import { createApiKeyEndpoints, hasApiKeys } from "./api-keys.js";
import { createUiEndpoints } from "./ui-endpoints.js";
import { createUserEndpoints } from "./user-endpoints.js";

export interface AdminPanelOptions {
  /**
   * Serves the built-in dashboard UI at `/dashboard`. Set to `false` when you
   * host your own UI (for example after `npx better-auth-panel eject-ui`) while
   * keeping all `/admin-dashboard/*` API endpoints active.
   * @default true
   */
  ui?: boolean;
  /**
   * Name shown in the dashboard.
   * @default "Better Auth Panel"
   */
  title?: string;
  /** Logo, colors and shape of the dashboard. */
  theme?: ThemeOptions;
  /**
   * Your app's login page: a path such as `/login`, or an absolute URL. Visitors
   * without a session are sent there with a `callbackURL` query parameter. By
   * default, the dashboard shows its own email and password form.
   */
  loginUrl?: string;
  /**
   * Roles that may change organizations they do not belong to. Every dashboard
   * admin can view organizations. Users in the admin plugin's `adminUserIds`
   * can always change them.
   * @default ["admin"]
   */
  organizationManagerRoles?: string[];
  /**
   * Refuses an admin's action on a user who has permissions that the admin
   * lacks, and assigning a role with such permissions. This also applies to
   * requests that go straight to the admin plugin.
   * @default true
   */
  protectHigherRoles?: boolean;
  /**
   * While the app has no admin, lets a signed-in user become the first one with
   * a code from the server's log.
   * @default true
   */
  firstAdminSetup?: boolean;
  /**
   * Records what admins do in your database. It adds an `adminAuditLog` table,
   * so run Better Auth's migration after turning it on.
   * @default false
   */
  auditLog?: boolean | AuditLogOptions;
  /**
   * Counts sign-ins, active users, returning users and, if you say where they
   * come from, countries. It adds the `adminMetric` and `adminUserActivity`
   * tables, so run Better Auth's migration after turning it on.
   * @default false
   */
  analytics?: boolean | AnalyticsOptions;
  /**
   * Additional fields with `input: false` that admins may change in the
   * dashboard, grouped by `user`, `organization`, `member` and `team`.
   */
  editableFields?: EditableFieldsOptions;
  /**
   * Custom actions shown on the user and organization pages. Create them with
   * `userAction()` and `organizationAction()`.
   */
  actions?: ActionDefinition[];
  /**
   * Custom pages and links shown in the menu. Create them with `customPage()`
   * and `menuLink()`.
   */
  pages?: PageDefinition[];
  /**
   * Custom read-only sections shown on the user and organization pages. Create
   * them with `userSection()` and `organizationSection()`.
   */
  sections?: SectionDefinition[];
}

export {
  customPage,
  menuLink,
  organizationAction,
  organizationSection,
  pageRowAction,
  userAction,
  userSection,
};
export type {
  AccountEventOptions,
  ActionAdmin,
  ActionDefinition,
  ActionField,
  ActionFields,
  ActionFieldValidator,
  ActionOrganization,
  ActionResult,
  ActionUser,
  AnalyticsOptions,
  AuditLogActionName,
  AuditLogCategory,
  AuditLogEntryContext,
  AuditLogEntryHandler,
  AuditLogEntryStatus,
  AuditLogHookEntry,
  AuditLogOptions,
  CustomPageDefinition,
  CustomPageOptions,
  EditableFieldsOptions,
  InferActionInput,
  InferPageFilters,
  MenuLinkDefinition,
  MenuLinkOptions,
  OrganizationActionAvailabilityContext,
  OrganizationActionContext,
  OrganizationActionOptions,
  OrganizationSectionDefinition,
  OrganizationSectionLoadContext,
  OrganizationSectionOptions,
  PageAdmin,
  PageCell,
  PageCellLink,
  PageColumns,
  PageDefinition,
  PageExportOptions,
  PageFilterDefinition,
  PageFilterOption,
  PageFilters,
  PageLoadContext,
  PageResult,
  PageRow,
  PageRowActionContext,
  PageRowActionDefinition,
  PageRowActionOptions,
  PageRowWithActions,
  PageStat,
  SectionAdmin,
  SectionCell,
  SectionCellLink,
  SectionColumns,
  SectionDefinition,
  SectionField,
  SectionOrganization,
  SectionResult,
  SectionRow,
  SectionUser,
  ThemeOptions,
  UserActionAvailabilityContext,
  UserActionContext,
  UserActionOptions,
  UserSectionDefinition,
  UserSectionLoadContext,
  UserSectionOptions,
};

/**
 * The endpoints only serve the dashboard, so they are left out of the type.
 * Inferring them would also break apps that emit declaration files.
 */
export interface AdminPanelPlugin {
  id: "admin-dashboard";
  init: NonNullable<BetterAuthPlugin["init"]>;
  schema?: BetterAuthPlugin["schema"];
}

/** @deprecated Use AdminPanelOptions instead. */
export type AdminDashboardOptions = AdminPanelOptions;

/** @deprecated Use AdminPanelPlugin instead. */
export type AdminDashboardPlugin = AdminPanelPlugin;

function validateOptions(options: AdminPanelOptions) {
  if (options.ui !== undefined && typeof options.ui !== "boolean") {
    throw new BetterAuthError("adminPanel: ui must be a boolean");
  }
  const roles = options.organizationManagerRoles;
  if (
    roles !== undefined &&
    (!Array.isArray(roles) ||
      roles.some((role) => typeof role !== "string" || !role.trim()))
  ) {
    throw new BetterAuthError(
      "adminPanel: organizationManagerRoles must be an array of role names"
    );
  }
  if (
    options.loginUrl !== undefined &&
    !/^(https?:\/\/|\/(?![/\\]))/.test(options.loginUrl)
  ) {
    throw new BetterAuthError(
      'adminPanel: loginUrl must be a path such as "/login" or an http(s) URL'
    );
  }
}

/**
 * Self-hosted admin panel and dashboard for Better Auth, served at `/dashboard`
 * under the Better Auth base path. Requires the `admin()` plugin.
 */
export const adminPanel = (
  options: AdminPanelOptions = {}
): AdminPanelPlugin => {
  validateOptions(options);
  validateTheme(options.theme);
  validateEditableFieldsOption(options.editableFields);
  const editableFields = options.editableFields;
  const actionRegistry = createActionRegistry(options.actions);
  const pageRegistry = createPageRegistry(options.pages);
  const sectionRegistry = createSectionRegistry(options.sections);
  const managerRoles = options.organizationManagerRoles ?? ["admin"];
  const auditLog = resolveAuditLogOptions(options.auditLog);
  const analytics = resolveAnalyticsOptions(options.analytics);
  const roles = {
    managerRoles: managerRoles.map((role) => role.trim()),
    viewerRoles: auditLog?.viewerRoles ?? [],
    actionRoles: actionRegistry.getPowerRules(),
    pageRoles: pageRegistry.getPowerRules(),
    sectionRoles: sectionRegistry.getPowerRules(),
  };
  const access = createAccessMiddleware(roles);
  const uiEnabled = options.ui ?? true;
  const protectHigherRoles = options.protectHigherRoles ?? true;
  const recorder =
    auditLog && createAuditLogRecorder(auditLog, actionRegistry, pageRegistry);

  const accountEvents =
    recorder &&
    auditLog?.accountEvents &&
    createAccountEventListener(recorder, auditLog.accountEvents);
  const listeners = [
    ...(analytics ? [createAnalyticsListener(analytics)] : []),
    ...(accountEvents ? [accountEvents.listener] : []),
  ];
  const tracker = listeners.length > 0 ? createRequestTracker(listeners) : null;

  const attached = new WeakSet<object>();
  const attachments = Object.fromEntries(
    Object.keys({ ...auditActions, ...guardedActions }).map((path) => [
      path,
      [
        ...(recorder && Object.hasOwn(auditActions, path)
          ? [
              {
                middleware: recorder.createMiddleware(path),
                position: "first" as const,
              },
            ]
          : []),
        ...(path === "/admin/update-user"
          ? [{ middleware: twoFactorFieldGuard, position: "last" as const }]
          : []),
        ...(protectHigherRoles && Object.hasOwn(guardedActions, path)
          ? [
              {
                middleware: createRoleGuard(guardedActions[path], roles),
                position: "last" as const,
              },
            ]
          : []),
      ],
    ])
  );

  const plugin = {
    id: "admin-dashboard",
    init(context) {
      if (!context.options.plugins?.some((plugin) => plugin.id === "admin")) {
        throw new BetterAuthError(
          'adminPanel requires the admin plugin. Add admin() from "better-auth/plugins" to your plugins.'
        );
      }
      validateEditableFields(context, editableFields);
      validateActionsContext(context, actionRegistry);
      validatePagesContext(context, pageRegistry);
      validateSectionsContext(context, sectionRegistry);
      attachMiddleware(
        context,
        ["admin", "organization", "admin-dashboard"],
        attachments,
        attached
      );
      if (!tracker) return;
      tracker.install(context);
      return {
        options: { databaseHooks: tracker.createDatabaseHooks(context) },
      };
    },
    endpoints: {
      ...(uiEnabled &&
        createUiEndpoints({
          title: options.title,
          loginUrl: options.loginUrl,
          theme: options.theme,
        })),
      dashboardGetSession: createAuthEndpoint(
        "/admin-dashboard/session",
        { method: "GET", use: [access] },
        async (ctx) => {
          const {
            user,
            canManageOrganizations,
            canListUsers,
            canViewAuditLog,
            isImpersonated,
            permissions,
            powers,
          } = ctx.context.access;
          const organization = getPluginOptions<OrganizationOptions>(
            ctx.context,
            "organization"
          );
          return ctx.json({
            user: {
              id: user.id,
              name: user.name,
              email: user.email,
              image: user.image ?? null,
              role: user.role ?? null,
            },
            canListUsers,
            isImpersonated,
            canViewAuditLog: auditLog !== null && canViewAuditLog,
            hasAccountEvents: Boolean(accountEvents) && canViewAuditLog,
            analytics: analytics && {
              hasCountries: hasCountrySource(analytics),
            },
            permissions,
            /** The role of new users when none is chosen. */
            defaultRole: getAdminOptions(ctx.context).defaultRole,
            /** Roles that this admin can assign. */
            userRoles: getUserRoles(ctx.context).filter(
              (role) =>
                !protectHigherRoles ||
                !hasMorePower(
                  ctx.context,
                  roles,
                  getRolePowers(ctx.context, roles, [role]),
                  powers
                )
            ),
            organizations: organization && {
              canManage: canManageOrganizations,
              canDelete:
                canManageOrganizations &&
                !organization.disableOrganizationDeletion,
              hasTeams: Boolean(organization.teams?.enabled),
              creatorRole: getCreatorRole(organization),
              roles: [
                ...new Set([
                  ...Object.keys(defaultRoles),
                  ...Object.keys(organization.roles ?? {}),
                ]),
              ],
            },
            customFields: getAllCustomFieldDefinitions(
              ctx.context,
              editableFields
            ),
            hasApiKeys: canListUsers && hasApiKeys(ctx.context),
            actions: {
              hasUser:
                canListUsers && actionRegistry.hasAllowed(powers, "user"),
              hasOrganization:
                Boolean(organization) &&
                actionRegistry.hasAllowed(powers, "organization"),
            },
            sections: {
              hasUser:
                canListUsers && sectionRegistry.hasAllowed(powers, "user"),
              hasOrganization:
                Boolean(organization) &&
                sectionRegistry.hasAllowed(powers, "organization"),
            },
            pages: pageRegistry.getVisibleMenu(ctx.context, ctx.context.access),
          });
        }
      ),
      ...createActionEndpoints(access, actionRegistry, {
        protectHigherRoles,
        roles,
      }),
      ...createPageEndpoints(access, pageRegistry),
      ...createSectionEndpoints(access, sectionRegistry),
      ...createFirstAdminEndpoints({
        isEnabled: options.firstAdminSetup ?? true,
        recorder,
      }),
      ...createApiKeyEndpoints(access),
      ...createUserEndpoints(access, {
        hasAnalytics: analytics !== null,
        protectHigherRoles,
        roles,
      }),
      ...createUserSecurityEndpoints(access),
      ...createCustomFieldEndpoints(access, editableFields),
      ...createOverviewEndpoints(access, {
        hasAuditLog: auditLog !== null,
        hasAccountEvents: Boolean(accountEvents),
      }),
      ...createOrganizationEndpoints(access, editableFields),
      ...createTeamEndpoints(access, editableFields),
      ...(auditLog && createAuditLogEndpoints(access, auditLog)),
      ...(analytics && createAnalyticsEndpoints(access, analytics)),
    },
    rateLimit: [
      {
        pathMatcher: (path) => path.startsWith(`${SETUP_PATH}/`),
        window: 60,
        max: 10,
      },
    ],
    ...((auditLog || analytics) && {
      schema: {
        ...(auditLog && auditLogSchema),
        ...(analytics && analyticsSchema),
      },
    }),
    ...(recorder && {
      hooks: { ...recorder.hooks, ...accountEvents?.hooks },
    }),
  } satisfies BetterAuthPlugin;
  return plugin;
};

/** @deprecated Use adminPanel() instead. It is the same plugin. */
export const adminDashboard = adminPanel;
