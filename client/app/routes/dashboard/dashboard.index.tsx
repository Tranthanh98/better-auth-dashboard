import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { Avatar } from "@/components/avatar";
import { AnalyticsPanels } from "@/components/analytics-panels";
import { BarList } from "@/components/charts/bar-list";
import { Heatmap } from "@/components/charts/heatmap";
import { TimeChart, type Point } from "@/components/charts/time-chart";
import { ErrorMessage, Loading, PageHeader } from "@/components/page";
import { Segmented } from "@/components/segmented";
import { SetupNotice } from "@/components/setup-notice";
import { Button } from "@/components/ui/button";
import { Card, Panel } from "@/components/ui/card";
import { useAccess } from "../../contexts/auth-context";
import { getActionLabel, STATUS_LABELS } from "../../lib/audit-log";
import {
  auditLog,
  fetchAnalytics,
  fetchAttention,
  fetchOverview,
  fetchUsers,
  type Analytics,
  type AttentionItem,
  type Created,
  type Overview,
} from "../../lib/dashboard-api";
import {
  formatNumber,
  formatRelative,
  getProviderName,
} from "../../lib/format";
import { useQuery } from "../../lib/hooks";
import { toPoints } from "../../lib/points";
import { cn } from "../../lib/utils";

const RANGES = [7, 30, 90];

export default function DashboardHome() {
  const access = useAccess();
  if (!access.hasPlugin) {
    return (
      <SetupNotice
        title="Add the dashboard plugin"
        message="The overview needs the dashboard plugin on your Better Auth server. You can still manage users without it."
        code={`import { adminDashboard } from "better-auth-admin/plugin";

plugins: [admin(), adminDashboard()]`}
      />
    );
  }
  if (!access.canListUsers) {
    return (
      <>
        <PageHeader title="Overview" />
        <p className="text-muted-foreground mt-2">
          Your role cannot view users, so there are no figures to show.
        </p>
      </>
    );
  }
  return <OverviewPage />;
}

function OverviewPage() {
  const { canViewAuditLog, analytics: hasAnalytics } = useAccess();
  const [days, setDays] = useState(30);
  const { data, error, isLoading, reload } = useQuery(String(days), () =>
    fetchOverview(days)
  );
  const analytics = useQuery(String(days), async () =>
    hasAnalytics ? fetchAnalytics(days) : null
  );

  return (
    <div className="grid gap-4">
      <PageHeader
        title="Overview"
        actions={
          <Segmented
            label="Date range"
            options={RANGES.map((value) => ({ value, label: `${value} days` }))}
            value={days}
            onChange={setDays}
          />
        }
      />
      {error && <ErrorMessage onRetry={reload}>{error}</ErrorMessage>}
      {analytics.error && (
        <ErrorMessage onRetry={analytics.reload}>
          {analytics.error}
        </ErrorMessage>
      )}
      {data ? (
        <div
          aria-busy={isLoading}
          className={cn("grid gap-4", isLoading && "opacity-60")}
        >
          <KeyFigures data={data} analytics={analytics.data} />
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_21rem]">
            <GrowthPanel data={data} analytics={analytics.data} />
            <AttentionPanel />
          </div>
          {analytics.data && (
            <AnalyticsPanels
              data={analytics.data}
              totalUsers={data.users.total}
            />
          )}
          <Breakdowns data={data} />
        </div>
      ) : (
        !error && <Loading />
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <NewUsersPanel />
        {canViewAuditLog && <ActivityPanel />}
      </div>
    </div>
  );
}

/** "+12%", or null when there is nothing to compare with. */
function getChange(current: number, previous: number | null) {
  if (!previous) return null;
  const percent = Math.round((current / previous - 1) * 100);
  return { text: `${percent < 0 ? "" : "+"}${percent}%`, isDown: percent < 0 };
}

function KeyFigures({
  data,
  analytics,
}: {
  data: Overview;
  analytics: Analytics | null;
}) {
  const { users, organizations, sessions, days } = data;
  const { current, previous } = users.created;
  const change = getChange(current, previous);
  const versus = `vs previous ${days} days`;
  const signIns = analytics?.signIns;
  const signInChange = signIns && getChange(signIns.current, signIns.previous);
  const inRange = `in ${days} days`;
  const figures = [
    {
      label: "Total users",
      value: users.total,
      delta: `+${formatNumber(current)}`,
      note: inRange,
    },
    {
      label: "New users",
      value: current,
      delta: change?.text,
      isDown: change?.isDown,
      note: change ? versus : inRange,
    },
    ...(signIns
      ? [
          {
            label: "Sign-ins",
            value: signIns.current,
            delta: signInChange?.text,
            isDown: signInChange?.isDown,
            note: signInChange ? versus : inRange,
          },
        ]
      : []),
    ...(organizations
      ? [
          {
            label: "Organizations",
            value: organizations.total,
            delta: `+${formatNumber(organizations.created.current)}`,
            note: inRange,
          },
        ]
      : []),
    ...(sessions
      ? [{ label: "Active sessions", value: sessions.total, note: "Right now" }]
      : []),
  ];
  return (
    <Card>
      <dl className="bg-border grid grid-cols-2 gap-px lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none max-lg:[&>:last-child:nth-child(odd)]:col-span-2">
        {figures.map((figure) => (
          <div key={figure.label} className="bg-card px-4 py-3.5 sm:px-5">
            <dt className="text-muted-foreground">{figure.label}</dt>
            <dd>
              <span className="block text-3xl leading-10 font-medium tracking-tight">
                {formatNumber(figure.value)}
              </span>
              <span className="text-[13px]">
                {figure.delta && (
                  <span
                    className={cn(
                      "font-medium",
                      figure.isDown
                        ? "text-destructive"
                        : figure.delta === "+0"
                          ? "text-muted-foreground"
                          : "text-success"
                    )}
                  >
                    {figure.delta}{" "}
                  </span>
                )}
                <span className="text-muted-foreground">{figure.note}</span>
              </span>
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

/** The total at the end of each period, counted back from today's total. */
function toTotals(created: Created, total: number): Point[] {
  let rest = total;
  return toPoints(created.points)
    .reverse()
    .map((point) => {
      const value = rest;
      rest -= point.value ?? 0;
      return { ...point, value };
    })
    .reverse();
}

const METRICS = {
  users: "New users",
  total: "Total users",
  signIns: "Sign-ins",
  organizations: "New organizations",
};

function GrowthPanel({
  data,
  analytics,
}: {
  data: Overview;
  analytics: Analytics | null;
}) {
  const [metric, setMetric] = useState<keyof typeof METRICS>("users");
  const [view, setView] = useState<"chart" | "table">("chart");
  const { users, organizations } = data;
  const points =
    metric === "organizations" && organizations
      ? toPoints(organizations.created.points)
      : metric === "total"
        ? toTotals(users.created, users.total)
        : metric === "signIns" && analytics
          ? toPoints(analytics.signIns.points)
          : toPoints(users.created.points);
  const metrics = (Object.keys(METRICS) as (keyof typeof METRICS)[]).filter(
    (name) =>
      (name !== "organizations" || organizations) &&
      (name !== "signIns" || analytics)
  );

  return (
    <section
      aria-label="Growth"
      className="bg-card min-w-0 overflow-hidden rounded-lg border"
    >
      <div className="bg-muted flex flex-wrap items-center justify-between gap-x-3 border-b px-1.5">
        <div
          role="group"
          aria-label="Metric"
          className="flex max-w-full overflow-x-auto"
        >
          {metrics.map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={metric === name}
              onClick={() => setMetric(name)}
              className="text-muted-foreground hover:text-foreground aria-pressed:border-brand aria-pressed:text-foreground h-12 border-b-2 border-transparent px-2.5 whitespace-nowrap focus-visible:-outline-offset-2 aria-pressed:font-medium"
            >
              {METRICS[name]}
            </button>
          ))}
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setView(view === "chart" ? "table" : "chart")}
          className="text-muted-foreground font-normal"
        >
          {view === "chart" ? "Show table" : "Show chart"}
        </Button>
      </div>
      <TimeChart
        name={METRICS[metric]}
        points={points}
        type={metric === "total" ? "line" : "bar"}
        view={view}
      />
    </section>
  );
}

/** For a date field, in the viewer's time zone. */
function getYesterday() {
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
  return [
    yesterday.getFullYear(),
    String(yesterday.getMonth() + 1).padStart(2, "0"),
    String(yesterday.getDate()).padStart(2, "0"),
  ].join("-");
}

const ATTENTION: Record<
  AttentionItem["type"],
  { title: string; note: string; to: () => string }
> = {
  "admins-without-two-factor": {
    title: "Admins without two-factor",
    note: "Their accounts can change any user",
    to: () => "/users?status=admins-without-two-factor",
  },
  "failed-actions": {
    title: "Failed admin actions",
    note: "In the last 24 hours",
    to: () => `/audit-log?status=failed&from=${getYesterday()}`,
  },
  "failed-sign-ins": {
    title: "Accounts with many failed sign-ins",
    note: "At least 10 in the last 24 hours",
    to: () =>
      `/audit-log?category=account&status=failed&from=${getYesterday()}`,
  },
  "sign-up-spike": {
    title: "Unusual number of sign-ups",
    note: "In 24 hours, at least 3 times the usual",
    to: () => "/users",
  },
  "invitations-expiring": {
    title: "Invitations expiring",
    note: "Within 24 hours",
    to: () => "/organizations?invitations=expiring",
  },
  "bans-ending": {
    title: "Bans ending",
    note: "Within 7 days",
    to: () => "/users?status=bans-ending",
  },
};

function AttentionPanel() {
  const { data, error } = useQuery("attention", fetchAttention);
  return (
    <Panel title="Needs attention">
      {error ? (
        <p role="alert" className="text-destructive p-4">
          {error}
        </p>
      ) : !data ? (
        <Loading />
      ) : data.items.length === 0 ? (
        <p className="text-muted-foreground m-auto p-6 text-center">
          Nothing needs your attention.
        </p>
      ) : (
        <ul className="divide-y">
          {data.items.map(({ type, count }) => {
            const { title, note, to } = ATTENTION[type];
            return (
              <li key={type}>
                <Link
                  to={to()}
                  className="hover:bg-muted flex items-center gap-3 px-4 py-3 focus-visible:-outline-offset-2"
                >
                  <span className="min-w-14 text-xl font-medium">
                    {formatNumber(count)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{title}</span>
                    <span className="text-muted-foreground text-[13px]">
                      {note}
                    </span>
                  </span>
                  <ArrowRight
                    aria-hidden
                    className="text-muted-foreground size-4 shrink-0"
                  />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

const MAX_BARS = 5;

/** Keeps the longest bars and adds up the rest. */
function limitBars(items: { name: string; count: number }[]) {
  if (items.length <= MAX_BARS) return items;
  const rest = items.slice(MAX_BARS - 1);
  return [
    ...items.slice(0, MAX_BARS - 1),
    {
      name: "All others",
      count: rest.reduce((sum, item) => sum + item.count, 0),
    },
  ];
}

function Breakdowns({ data }: { data: Overview }) {
  const { users, heatmap, signInMethods, sessions } = data;
  return (
    <div className="grid gap-4 md:grid-cols-2 md:[&>:last-child:nth-child(odd)]:col-span-2">
      {heatmap && (
        <Panel title="When people sign up" aside="Last 90 days, UTC">
          <Heatmap values={heatmap} />
        </Panel>
      )}
      <Panel title="Users by status" aside="All users">
        <BarList
          items={[
            { name: "Active", count: users.active },
            { name: "Unverified", count: users.unverified },
            { name: "Banned", count: users.banned },
          ]}
        />
      </Panel>
      {signInMethods.length > 0 && (
        <Panel title="Sign-in methods" aside="Linked accounts">
          <BarList
            items={limitBars(
              signInMethods.map(({ id, count }) => ({
                name: getProviderName(id),
                count,
              }))
            )}
          />
        </Panel>
      )}
      {sessions && (
        <Panel
          title="Active sessions"
          aside={sessions.isSample ? "By browser, from a sample" : "By browser"}
        >
          <BarList items={limitBars(sessions.browsers)} />
        </Panel>
      )}
    </div>
  );
}

function NewUsersPanel() {
  const access = useAccess();
  const { data, error } = useQuery("new-users", () =>
    fetchUsers(access, {
      limit: 5,
      offset: 0,
      sortBy: "createdAt",
      sortDirection: "desc",
    })
  );
  return (
    <Panel
      title="New users"
      aside={
        <Link to="/users" className="hover:text-foreground">
          View all
        </Link>
      }
    >
      {error ? (
        <p role="alert" className="text-destructive p-4">
          {error}
        </p>
      ) : !data ? (
        <Loading />
      ) : (
        <ul className="divide-y">
          {data.users.map((user) => (
            <li key={user.id}>
              <Link
                to={`/users/${encodeURIComponent(user.id)}`}
                className="hover:bg-muted flex items-center gap-3 px-4 py-2.5 focus-visible:-outline-offset-2"
              >
                <Avatar name={user.name || user.email} image={user.image} />
                <span className="min-w-0 flex-1 truncate">
                  {user.name}{" "}
                  <span className="text-muted-foreground">{user.email}</span>
                </span>
                <span className="text-muted-foreground text-[13px] whitespace-nowrap">
                  {formatRelative(user.createdAt)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function ActivityPanel() {
  const { data, error } = useQuery("activity", () =>
    auditLog.list({ limit: 5, offset: 0 })
  );
  return (
    <Panel
      title="Admin activity"
      aside={
        <Link to="/audit-log" className="hover:text-foreground">
          View all
        </Link>
      }
    >
      {error ? (
        <p role="alert" className="text-destructive p-4">
          {error}
        </p>
      ) : !data ? (
        <Loading />
      ) : data.entries.length === 0 ? (
        <p className="text-muted-foreground p-6 text-center">
          No admin actions yet
        </p>
      ) : (
        <ul className="divide-y">
          {data.entries.map((entry) => (
            <li
              key={entry.id}
              className="flex min-h-12 items-center gap-3 px-4 py-2"
            >
              <span className="min-w-0 flex-1 truncate">
                <span className="font-medium">
                  {getActionLabel(entry.action)}
                </span>{" "}
                <span className="text-muted-foreground">
                  {entry.actorLabel || entry.actorId}
                  {entry.targetLabel && ` → ${entry.targetLabel}`}
                </span>
              </span>
              {entry.status !== "success" && (
                <span className="text-destructive text-[13px] whitespace-nowrap">
                  {STATUS_LABELS[entry.status]}
                </span>
              )}
              <span className="text-muted-foreground text-[13px] whitespace-nowrap">
                {formatRelative(entry.createdAt)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
